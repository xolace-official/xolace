// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	asAdmin,
	asNewUser,
	makeIdentity,
	type SeededUser,
} from "../test/harness.helpers";
import {
	aggregatesMock,
	noopJob,
	posthogMock,
	rateLimiterMock,
} from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../productFeedbackFlags", async (orig) => ({
	...(await orig<typeof import("../productFeedbackFlags")>()),
	flagSubjectOnStream: noopJob(),
}));

const ADMIN = 9;
const DEC_10 = Date.UTC(2026, 11, 10, 12);
const ADDRESS = "maker@example.com";

const OLD_CONTEXT = {
	appVersion: "1.17.0",
	platform: "ios",
	route: "/pieces/new",
	themeName: "quiet",
};
const CONTEXT = {
	...OLD_CONTEXT,
	appVersion: "1.18.0",
	buildNumber: "412",
	channel: "production",
	updateId: "0b1c2d3e-ota",
};

const clerk = vi.hoisted(() => ({ calls: [] as string[] }));

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(DEC_10);
	clerk.calls.length = 0;
	vi.stubEnv("CLERK_SECRET_KEY", "sk_test_key");
	vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
		const url = String(input);
		if (!url.startsWith("https://api.clerk.com/")) {
			return Promise.reject(new Error(`unexpected fetch: ${url}`));
		}
		clerk.calls.push(url);
		return Promise.resolve(
			Response.json({
				email_addresses: [
					{
						email_address: ADDRESS,
						id: "idn_primary",
						verification: { status: "verified" },
					},
				],
				id: makeIdentity().subject,
				primary_email_address_id: "idn_primary",
			})
		);
	});
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

const admin = (user: SeededUser) => asAdmin(ADMIN, user.root);

type Kind = "bug" | "idea" | "concern";

async function send(
	user: SeededUser,
	over: {
		kind?: Kind;
		text?: string;
		mayContact?: boolean;
		context?: typeof OLD_CONTEXT;
	} = {}
): Promise<Id<"product_feedback">> {
	await user.t.mutation(api.productFeedback.submit, {
		context: over.context ?? CONTEXT,
		kind: over.kind ?? "bug",
		text: over.text ?? "the piece never finished",
		...(over.mayContact !== undefined && { mayContact: over.mayContact }),
	});
	const rows = await user.root.run((ctx) =>
		ctx.db.query("product_feedback").order("desc").take(1)
	);
	const [row] = rows;
	if (!row) {
		throw new Error("submit wrote no row");
	}
	return row._id;
}

describe("productFeedback.submit, read back by admin", () => {
	it("still takes an old build's call, which reads as new and no consent", async () => {
		const maker = await asNewUser();
		const id = await send(maker, { context: OLD_CONTEXT, kind: "idea" });

		const item = await admin(maker).query(api.admin.productFeedback.get, {
			feedbackId: id,
		});
		expect(item).toMatchObject({
			context: OLD_CONTEXT,
			kind: "idea",
			mayContact: false,
			status: "new",
		});
	});

	it("reads a row from before #1066, with no status or consent, as new and no", async () => {
		const maker = await asNewUser();
		const id = await maker.root.run((ctx) =>
			ctx.db.insert("product_feedback", {
				context: OLD_CONTEXT,
				createdAt: DEC_10,
				emotionalProfileId: maker.profileId,
				kind: "bug",
				text: "old",
			})
		);
		const item = await admin(maker).query(api.admin.productFeedback.get, {
			feedbackId: id,
		});
		expect(item).toMatchObject({ mayContact: false, status: "new" });
	});
});

describe("admin.productFeedback.contactEmail", () => {
	it("reads the sender's address from Clerk when they said yes, and never stores it", async () => {
		const maker = await asNewUser();
		const id = await send(maker, { mayContact: true });

		expect(
			await admin(maker).action(api.admin.productFeedback.contactEmail, {
				feedbackId: id,
			})
		).toEqual({ address: ADDRESS, status: "found" });
		expect(clerk.calls).toEqual([
			`https://api.clerk.com/v1/users/${makeIdentity().subject}`,
		]);
		const row = await maker.root.run((ctx) =>
			ctx.db.get("product_feedback", id)
		);
		expect(JSON.stringify(row)).not.toContain(ADDRESS);
	});

	it.each([
		["said no", false],
		["were never asked", undefined],
	])("asks Clerk nothing when they %s", async (_, mayContact) => {
		const maker = await asNewUser();
		const id = await send(maker, {
			...(mayContact !== undefined && { mayContact }),
		});
		expect(
			await admin(maker).action(api.admin.productFeedback.contactEmail, {
				feedbackId: id,
			})
		).toEqual({ status: "no_consent" });
		expect(clerk.calls).toEqual([]);
	});
});
