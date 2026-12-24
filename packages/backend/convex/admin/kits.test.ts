// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	admin,
	decide,
	declareAge,
	edit,
	made,
	NOW,
	pageOf,
	remixed,
	setUp,
	starting,
	submit,
	submitted,
} from "../kits/review.helpers";
import { expectCode } from "../test/fixtures.helpers";
import type { SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";

/**
 * Admin's Queue and Kits screens (#1244): what a reviewer sees, every decision
 * and refusal, what an approval lists, and what its maker hears.
 */

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
const captured = vi.hoisted(
	() => [] as { event: string; properties: object }[]
);
vi.mock("../posthog", () => ({
	posthog: {
		capture: (_ctx: unknown, event: (typeof captured)[number]) => {
			captured.push(event);
			return Promise.resolve();
		},
	},
}));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragFake(store));
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));

/** The wording read finds nothing: what's flagged is `review.test.ts`'s. */
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: () =>
				Promise.resolve({
					content: [{ text: '{"flagged": []}', type: "text" }],
					id: crypto.randomUUID(),
					usage: { input_tokens: 500, output_tokens: 20 },
				}),
		},
	}),
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: () => Promise.resolve({ kind: "pass" }),
}));

const pushes = vi.hoisted(
	() => [] as { emotionalProfileId: string; notification: object }[]
);
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	sendPushToProfile: (_ctx: unknown, push: (typeof pushes)[number]) => {
		pushes.push(push);
		return Promise.resolve(1);
	},
}));

const HOUR = 3_600_000;

beforeEach(() => {
	captured.length = 0;
	pushes.length = 0;
	store.clear();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

const opened = (u: SeededUser, reviewId: string, n = 9) =>
	admin(u, n).query(api.admin.kits.openReview, { reviewId });

const settle = (u: SeededUser) =>
	u.root.finishAllScheduledFunctions(vi.runAllTimers);

const notices = (u: SeededUser) => u.t.query(api.kits.notices.list, {});

const allowPush = (u: SeededUser, more: object = {}) =>
	u.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", u.profileId))
			.unique();
		if (prefs) {
			await ctx.db.patch("preferences", prefs._id, {
				notifications: { ...prefs.notifications, enabled: true, ...more },
			});
		}
	});

const sentLink = async (u: SeededUser, kitId: string) => {
	const link = await u.t.action(api.kits.share.link, {
		acknowledged: true,
		firstName: "Efua",
		kitId,
	});
	return link.ok ? (link.url.split("/").pop() ?? "") : "";
};

describe("an approval", () => {
	it("lists the version that was sent, with the credit they agreed to, new on the shelf by when", async () => {
		const { maker, other } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		vi.setSystemTime(NOW + HOUR);

		await decide(maker, reviewId, { note: "Lovely" });

		const { kit, review, version } = await maker.root.run(async (ctx) => {
			const row = await ctx.db.get("kit_reviews", reviewId);
			return {
				kit: await ctx.db.get("kits", kitId),
				review: row,
				version: row && (await ctx.db.get("kit_versions", row.versionId)),
			};
		});
		expect(review).toMatchObject({
			decidedAt: NOW + HOUR,
			decidedBy: "user_test_9",
			note: "Lovely",
			rulesVersion: "1",
			state: "approved",
		});
		expect(kit).toMatchObject({
			credit: { campus: "KNUST", firstName: "Efua", kind: "person" },
			listedAt: NOW + HOUR,
			liveVersionId: review?.versionId,
			shelf: "listed",
		});
		expect(kit?.pendingReviewId).toBeUndefined();
		expect(version?.sentAt).toBe(NOW + HOUR);
		expect(await pageOf(other, { kitId })).toMatchObject({
			kind: "shelf",
			kit: { maker: { credit: { campus: "KNUST", firstName: "Efua" } } },
		});
	});

	it("is refused once something it opens is gone, or its maker is leaving", async () => {
		const { maker } = await setUp();
		const { reviewId } = await submitted(maker);
		await maker.root.run((ctx) =>
			ctx.db.patch("users", maker.userId, { accountStatus: "deleted" })
		);
		await expectCode(() => decide(maker, reviewId), "maker_gone");

		await maker.root.run(async (ctx) => {
			await ctx.db.patch("users", maker.userId, { accountStatus: "active" });
			const review = await ctx.db.get("kit_reviews", reviewId);
			const version =
				review && (await ctx.db.get("kit_versions", review.versionId));
			await ctx.db.patch("kit_versions", version?._id as Id<"kit_versions">, {
				items: version?.items.map((item) => ({
					...item,
					contentKey: "gone",
					kind: "read" as const,
				})),
			});
		});
		await expectCode(() => decide(maker, reviewId), "content_unavailable");
		expect((await opened(maker, reviewId))?.review.state).toBe("waiting");
	});
});

describe("a decision", () => {
	it("is refused for an admin who made the kit or entered it", async () => {
		const { maker } = await setUp();
		const { reviewId } = await submitted(maker);
		// Admin 1 is the maker's own sign-in.
		expect((await opened(maker, reviewId, 1))?.own).toBe(true);
		for (const outcome of ["approved", "changes_asked", "rejected"] as const) {
			await expectCode(
				() => decide(maker, reviewId, { outcome, reason: "fasting" }, 1),
				"own_kit"
			);
		}

		await maker.root.run((ctx) =>
			ctx.db.patch("kit_reviews", reviewId, {
				enteredBy: "user_test_9",
				makerType: "partner",
				makerUserId: undefined,
			})
		);
		await expectCode(() => decide(maker, reviewId), "own_kit");
		await decide(maker, reviewId, {}, 8);
	});

	it.each([
		["changes_asked", "already_reviewed", { ok: true }],
		["rejected", "rejected", { code: "rejected", ok: false }],
	] as const)(
		"of %s leaves the kit off the shelf, its maker told why, and goes again only for changes asked",
		async (outcome, code, changed) => {
			const { maker, other } = await setUp();
			const { kitId, reviewId } = await submitted(maker);

			await decide(maker, reviewId, {
				note: "Take the ice bath out",
				outcome,
				reason: "extreme_cold",
			});

			expect(await pageOf(other, { kitId })).toEqual({ kind: "closed" });
			expect(await pageOf(maker, { kitId })).toMatchObject({
				canEdit: true,
				review: {
					note: "Take the ice bath out",
					reason: "extreme_cold",
					state: outcome,
				},
			});
			expect(await maker.t.query(api.kits.mine.made, {})).toMatchObject([
				{ state: outcome },
			]);
			expect(await submit(maker, kitId)).toMatchObject({ code });
			await edit(maker, kitId, "A cold shower");
			expect(await submit(maker, kitId)).toEqual(changed);
		}
	);

	it("to reject holds for what its maker remixes from it too, before or after, and for nobody else's", async () => {
		const { maker, other } = await setUp();
		const kitId = await made(maker);
		const link = await maker.t.action(api.kits.share.link, {
			firstName: "Efua",
			kitId,
		});
		const before = await remixed(maker, await remixed(maker, kitId));
		await submit(maker, kitId);
		const [row] = await admin(maker).query(api.admin.kits.listQueue, {});
		await decide(maker, row?.id as Id<"kit_reviews">, {
			outcome: "rejected",
			reason: "names_person",
		});
		const after = await remixed(maker, kitId);

		for (const again of [before, after]) {
			expect(await submit(maker, again)).toMatchObject({ code: "rejected" });
			expect(await pageOf(maker, { kitId: again })).not.toHaveProperty(
				"canSubmit"
			);
		}

		await declareAge(other);
		await other.t.mutation(api.kits.install.add, {
			acknowledgedUnreviewed: true,
			shareId: link.ok ? (link.url.split("/").pop() ?? "") : "",
		});
		expect(await submit(other, await remixed(other, kitId))).toEqual({
			ok: true,
		});
	});

	it("is answered by another name or campus only when changes were asked", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await decide(maker, reviewId);
		// Off the shelf again, as a delisting its maker may answer will leave it (#1247).
		await maker.root.run((ctx) =>
			ctx.db.patch("kits", kitId, { shelf: "none" })
		);

		const shown = await starting(maker, kitId);
		expect(shown).toMatchObject({ blocked: "already_reviewed" });
		expect(shown).not.toHaveProperty("creditHelps");
		expect(
			await submit(maker, kitId, { credit: { firstName: "Ama" } })
		).toMatchObject({ code: "already_reviewed" });
	});
});

describe("what the maker hears", () => {
	it("is a notice with the reason and note, and a push that says only there's news", async () => {
		const { maker } = await setUp();
		await allowPush(maker);
		const { kitId, reviewId } = await submitted(maker);

		await decide(maker, reviewId, {
			note: "Leave Kofi out",
			outcome: "changes_asked",
			reason: "names_person",
		});
		await settle(maker);

		expect(await notices(maker)).toMatchObject([
			{
				kind: "changes_asked",
				kitId,
				kitName: "Exam night",
				note: "Leave Kofi out",
				reason: "names_person",
			},
		]);
		expect(pushes).toHaveLength(1);
		const { notification } = pushes[0] ?? {};
		expect(notification).toMatchObject({
			data: { type: "kit_news" },
			title: "There's news about your kit",
		});
		const pushed = JSON.stringify(notification);
		for (const kept of ["Exam night", "Kofi", "names_person", "changes"]) {
			expect(pushed).not.toContain(kept);
		}
		expect(notification).not.toHaveProperty("body");
	});

	it("isn't pushed with notifications off, or once they've seen it in the app", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await allowPush(maker, { enabled: false });
		await decide(maker, reviewId, {
			outcome: "changes_asked",
			reason: "fasting",
		});
		await settle(maker);
		expect(pushes).toEqual([]);

		await allowPush(maker);
		await edit(maker, kitId, "Walk far");
		await submit(maker, kitId);
		const [row] = await admin(maker).query(api.admin.kits.listQueue, {});
		await decide(maker, row?.id as Id<"kit_reviews">);
		await maker.t.mutation(api.kits.notices.markSeen, {
			noticeIds: (await notices(maker)).map(({ id }) => id),
		});
		await settle(maker);
		expect(pushes).toEqual([]);
	});
});

describe("Kits", () => {
	const list = (u: SeededUser) => admin(u).query(api.admin.kits.list, {});

	it("lists what others had or were sent, never a draft, and never a version still its maker's alone", async () => {
		const { maker } = await setUp();
		const draft = await made(maker, { name: "Mine alone" });
		const kitId = await made(maker, { name: "Shared once" });
		await sentLink(maker, kitId);
		await edit(maker, kitId, "Text Kofi");

		expect(await list(maker)).toMatchObject({
			complete: true,
			kits: [{ id: kitId, name: "Shared once", state: "link_only" }],
		});
		const get = (id: string) =>
			admin(maker).query(api.admin.kits.get, { kitId: id });
		expect(await get(draft)).toBeNull();
		const page = await get(kitId);
		expect(page?.versions.map(({ number }) => number)).toEqual([1]);
		expect(JSON.stringify(page)).not.toContain("Kofi");
	});
});
