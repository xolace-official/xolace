import { KIT_REPORT_REASONS } from "@xolace/backend/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fieldsIn, reportFrom, WEB_REASONS } from "./report-model";
import { sendReport } from "./send-report";

// What can go wrong (#1247): a report lost and thanked for, one sent as anything
// else than was picked, or the kit's id or their words left in the server's log.

vi.mock("@/env", () => ({
	ENV: {
		KIT_REPORT_SECRET: "test-secret",
		NEXT_PUBLIC_CONVEX_URL: "https://calm-otter-1.convex.cloud",
	},
}));

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const filled = (fields: Record<string, string>) => {
	const form = new FormData();
	for (const [name, value] of Object.entries(fields)) {
		form.set(name, value);
	}
	return reportFrom(fieldsIn(form));
};

describe("what the form sends", () => {
	it("is the reason picked, with spam marked on something else", () => {
		expect(filled({ email: " ", note: "", reason: "self_harm" })).toEqual({
			body: { reason: "self_harm" },
		});
		expect(
			filled({ email: "ama@example.com", note: " Sells tea ", reason: "spam" })
		).toEqual({
			body: {
				email: "ama@example.com",
				note: "Sells tea",
				reason: "something_else",
				spam: true,
			},
		});
	});

	it("offers every reason there is, and spam", () => {
		expect([...WEB_REASONS].sort()).toEqual(
			[...Object.keys(KIT_REPORT_REASONS), "spam"].sort()
		);
	});

	it("waits for a reason it knows, and an email that is one", () => {
		expect(filled({ note: "Hm" })).toEqual({ why: "invalid" });
		expect(filled({ reason: "toString" })).toEqual({ why: "invalid" });
		expect(filled({ email: "ama@", reason: "harassment" })).toEqual({
			why: "email",
		});
	});
});

describe("passing a report on", () => {
	const answered = (response: () => Response) => {
		const fetched = vi.fn(async (_url: string, _init: RequestInit) =>
			response()
		);
		vi.stubGlobal("fetch", fetched);
		return fetched;
	};
	const send = () =>
		sendReport(
			"k3x9p2m7q1w8e5r4t6y0u2i9",
			{ reason: "self_harm" },
			"203.0.113.7"
		);

	it("proves it came from the website, and says whose visit it is", async () => {
		const fetched = answered(() => Response.json({ ok: true }));
		expect(await send()).toBeNull();
		const [url, init] = fetched.mock.calls[0] ?? [];
		expect(url).toBe("https://calm-otter-1.convex.site/kits/report");
		expect(init?.headers).toMatchObject({
			Authorization: "Bearer test-secret",
			"X-Visitor-Ip": "203.0.113.7",
		});
		expect(JSON.parse(String(init?.body))).toEqual({
			id: "k3x9p2m7q1w8e5r4t6y0u2i9",
			reason: "self_harm",
		});
	});

	it("says why it didn't go in", async () => {
		answered(() =>
			Response.json({ code: "too_many", ok: false }, { status: 429 })
		);
		expect(await send()).toBe("too_many");
	});

	it.each([
		["with no answer it can read", () => new Response(null, { status: 401 })],
		[
			"when it can't be reached",
			() => {
				throw new Error("offline");
			},
		],
	])(
		"never thanks them %s, and logs nothing of the kit",
		async (_, response) => {
			const log = vi
				.spyOn(console, "error")
				.mockImplementation(() => undefined);
			answered(response);
			expect(await send()).toBe("unsent");
			expect(log).toHaveBeenCalledOnce();
			expect(String(log.mock.calls[0])).not.toContain("k3x9p2m7");
		}
	);
});
