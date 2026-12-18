// @vitest-environment edge-runtime
/**
 * Admin's product feedback (#1066): the list, one item, its sender's email
 * when they agreed to be contacted, and resolve / reopen. Feedback is sent
 * through the functions the app calls. Failure modes: a non-admin gets in;
 * an old build's submit (no `mayContact`, no build or channel) is refused or
 * reads as consent; an old row without a status drops out of "new"; the list
 * is out of order, filters wrongly or loses rows across pages; the email is
 * read without consent, or stored on the row; a status change leaves no
 * record of who and when.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	asAdmin,
	asNewUser,
	asUser,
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
const FORBIDDEN = /forbidden|Admin role required/;
const DEC_10 = Date.UTC(2026, 11, 10, 12);
const MINUTE = 60_000;
const ADDRESS = "maker@example.com";

/** What a build before #1066 sends: no build, update or channel. */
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

/** Sends feedback as `user` and returns the newest row's id. */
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
	it("keeps the new context fields and the consent", async () => {
		const maker = await asNewUser();
		const id = await send(maker, { mayContact: true });

		const item = await admin(maker).query(api.admin.productFeedback.get, {
			feedbackId: id,
		});
		expect(item).toMatchObject({
			context: CONTEXT,
			createdAt: DEC_10,
			kind: "bug",
			mayContact: true,
			profileId: maker.profileId,
			status: "new",
			text: "the piece never finished",
		});
	});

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

/** Sends one of each kind a minute apart, then a flag; oldest first. */
async function mixedFeedback() {
	const maker = await asNewUser();
	const other = await asNewUser(2, maker.root);
	const ids: Id<"product_feedback">[] = [];
	for (const kind of ["bug", "idea", "concern", "bug"] as const) {
		ids.push(await send(maker, { kind, text: `${kind} ${ids.length}` }));
		vi.setSystemTime(Date.now() + MINUTE);
	}
	const conversationId = await maker.root.run((ctx) =>
		ctx.db.insert("xolacer_conversations", {
			requestedAt: Date.now(),
			status: "open",
			userProfileId: maker.profileId,
			xolacerProfileId: other.profileId,
		})
	);
	await maker.t.mutation(api.productFeedbackFlags.flagMessage, {
		context: OLD_CONTEXT,
		conversationId,
		messageId: "msg_1",
	});
	vi.setSystemTime(Date.now() + MINUTE);
	// Settings' old feedback, as #1068's migration writes it: no status.
	const general = await maker.root.run((ctx) =>
		ctx.db.insert("product_feedback", {
			context: { ...OLD_CONTEXT, appVersion: "unknown", route: "settings" },
			createdAt: Date.now(),
			emotionalProfileId: maker.profileId,
			kind: "general",
			text: "general 5",
		})
	);
	return { general, ids, maker };
}

const list = (
	user: SeededUser,
	args: {
		kind?: "bug" | "idea" | "concern" | "flag" | "general";
		status?: "new" | "resolved";
		numItems?: number;
		cursor?: string | null;
	} = {}
) =>
	admin(user).query(api.admin.productFeedback.list, {
		...(args.kind && { kind: args.kind }),
		paginationOpts: {
			cursor: args.cursor ?? null,
			numItems: args.numItems ?? 20,
		},
		...(args.status && { status: args.status }),
	});

const setStatus = (
	user: SeededUser,
	feedbackId: Id<"product_feedback">,
	status: "new" | "resolved"
) =>
	admin(user).mutation(api.admin.productFeedback.setStatus, {
		feedbackId,
		status,
	});

describe("admin.productFeedback.get", () => {
	it("reads a mistyped id from the URL as not found", async () => {
		const maker = await asNewUser();
		await send(maker);

		const item = await admin(maker).query(api.admin.productFeedback.get, {
			feedbackId: "not-a-feedback-id",
		});
		expect(item).toBeNull();
	});
});

describe("admin.productFeedback.list", () => {
	it("lists every kind newest first, with the first line of the text", async () => {
		const { maker } = await mixedFeedback();
		const { page, isDone } = await list(maker);
		expect(isDone).toBe(true);
		expect(page.map((item) => item.kind)).toEqual([
			"general",
			"flag",
			"bug",
			"concern",
			"idea",
			"bug",
		]);
		expect(page[0]).toMatchObject({
			firstLine: "general 5",
			route: "settings",
			status: "new",
		});
	});

	it("filters by kind, and by kind and status", async () => {
		const { ids, maker } = await mixedFeedback();
		const bugs = await list(maker, { kind: "bug" });
		expect(bugs.page.map((item) => item._id)).toEqual([ids[3], ids[0]]);

		await setStatus(maker, ids[0] as Id<"product_feedback">, "resolved");
		const newBugs = await list(maker, { kind: "bug", status: "new" });
		expect(newBugs.page.map((item) => item._id)).toEqual([ids[3]]);
		const resolvedBugs = await list(maker, { kind: "bug", status: "resolved" });
		expect(resolvedBugs.page.map((item) => item._id)).toEqual([ids[0]]);
	});

	it("counts a row with no status as new, and leaves resolved ones out", async () => {
		const { general, ids, maker } = await mixedFeedback();
		await setStatus(maker, ids[1] as Id<"product_feedback">, "resolved");

		const fresh = await list(maker, { status: "new" });
		expect(fresh.page.map((item) => item._id)).toContain(general);
		expect(fresh.page.map((item) => item._id)).not.toContain(ids[1]);
		expect(fresh.page).toHaveLength(5);

		const resolved = await list(maker, { status: "resolved" });
		expect(resolved.page.map((item) => item._id)).toEqual([ids[1]]);
	});

	it("pages through everything once, in order", async () => {
		const { maker } = await mixedFeedback();
		const seen: string[] = [];
		let cursor: string | null = null;
		for (;;) {
			const result = await list(maker, { cursor, numItems: 4 });
			seen.push(...result.page.map((item) => item.firstLine));
			if (result.isDone) {
				break;
			}
			cursor = result.continueCursor;
		}
		expect(seen).toEqual([
			"general 5",
			"",
			"bug 3",
			"concern 2",
			"idea 1",
			"bug 0",
		]);
	});

	it("shows only the first line of a long text, cut short", async () => {
		const maker = await asNewUser();
		await send(maker, {
			text: `${"x".repeat(300)}\nsecond line`,
		});
		const { page } = await list(maker);
		expect(page[0]?.firstLine.length).toBeLessThanOrEqual(120);
		expect(page[0]?.firstLine).not.toContain("second line");
	});
});

describe("admin.productFeedback.setStatus", () => {
	it("resolves and reopens, recording which admin and when", async () => {
		const maker = await asNewUser();
		const id = await send(maker);

		vi.setSystemTime(DEC_10 + MINUTE);
		expect(await setStatus(maker, id, "resolved")).toEqual({ changed: true });
		expect(
			await admin(maker).query(api.admin.productFeedback.get, {
				feedbackId: id,
			})
		).toMatchObject({
			resolvedAt: DEC_10 + MINUTE,
			resolvedBy: makeIdentity(ADMIN).subject,
			status: "resolved",
		});

		vi.setSystemTime(DEC_10 + 2 * MINUTE);
		expect(await setStatus(maker, id, "new")).toEqual({ changed: true });
		expect(
			await admin(maker).query(api.admin.productFeedback.get, {
				feedbackId: id,
			})
		).toMatchObject({
			reopenedAt: DEC_10 + 2 * MINUTE,
			reopenedBy: makeIdentity(ADMIN).subject,
			resolvedAt: DEC_10 + MINUTE,
			status: "new",
		});
	});

	it("changes nothing when the item already has that status", async () => {
		const maker = await asNewUser();
		const id = await send(maker);
		expect(await setStatus(maker, id, "new")).toEqual({ changed: false });
		await setStatus(maker, id, "resolved");
		vi.setSystemTime(DEC_10 + MINUTE);
		expect(await setStatus(maker, id, "resolved")).toEqual({ changed: false });
		expect(
			await admin(maker).query(api.admin.productFeedback.get, {
				feedbackId: id,
			})
		).toMatchObject({ resolvedAt: DEC_10 });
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

	it("has no one to ask once the sender deleted their account", async () => {
		const maker = await asNewUser();
		const id = await send(maker, { mayContact: true });
		await maker.root.run((ctx) =>
			ctx.db.patch("product_feedback", id, { emotionalProfileId: undefined })
		);
		expect(
			await admin(maker).action(api.admin.productFeedback.contactEmail, {
				feedbackId: id,
			})
		).toEqual({ status: "no_sender" });
		expect(clerk.calls).toEqual([]);
	});
});

describe("admin.productFeedback, as a non-admin", () => {
	it("refuses every function", async () => {
		const maker = await asNewUser();
		const id = await send(maker, { mayContact: true });
		const user = asUser(1, maker.root);

		await expect(
			user.query(api.admin.productFeedback.list, {
				paginationOpts: { cursor: null, numItems: 10 },
			})
		).rejects.toThrow(FORBIDDEN);
		await expect(
			user.query(api.admin.productFeedback.get, { feedbackId: id })
		).rejects.toThrow(FORBIDDEN);
		await expect(
			user.action(api.admin.productFeedback.contactEmail, { feedbackId: id })
		).rejects.toThrow(FORBIDDEN);
		await expect(
			user.mutation(api.admin.productFeedback.setStatus, {
				feedbackId: id,
				status: "resolved",
			})
		).rejects.toThrow(FORBIDDEN);
		expect(clerk.calls).toEqual([]);
	});
});
