// @vitest-environment edge-runtime
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	declareAge,
	edit,
	made,
	NOW,
	ownPiece,
	pageOf,
	plain,
	remixed,
	setUp,
	starting,
	submit,
	submitted,
} from "../kits/review.helpers";
import { expectCode } from "../test/fixtures.helpers";
import { asAdmin, type SeededUser } from "../test/harness.helpers";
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
const DAY = 24 * HOUR;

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

const admin = (u: SeededUser, n = 9) => asAdmin(n, u.root);

const decide = (
	u: SeededUser,
	reviewId: Id<"kit_reviews">,
	more: Partial<FunctionArgs<typeof api.admin.kits.decide>> = {},
	n = 9
) =>
	admin(u, n).mutation(api.admin.kits.decide, {
		outcome: "approved",
		reviewId,
		rulesVersion: "1",
		...more,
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

describe("the queue", () => {
	it("lists what waits by time left, and says how the week is going", async () => {
		const { maker, other } = await setUp();
		await declareAge(other);
		const first = await submitted(maker);
		vi.setSystemTime(NOW + HOUR);
		const second = await submitted(other, { name: "Sunday dread" });

		const rows = await admin(maker).query(api.admin.kits.listQueue, {});
		expect(rows).toMatchObject([
			{
				credit: { campus: "KNUST", firstName: "Efua" },
				dueAt: NOW + 72 * HOUR,
				id: first.reviewId,
				name: "Exam night",
				own: false,
			},
			{ id: second.reviewId, name: "Sunday dread" },
		]);

		await decide(maker, second.reviewId);
		const later = NOW + 73 * HOUR;
		expect(
			await admin(maker).query(api.admin.kits.workload, {
				now: later,
				since: later - 6 * DAY,
			})
		).toEqual({
			decided: [{ admin: "user_test_9", count: 1 }],
			oldestAt: NOW,
			overdue: 1,
			waiting: 1,
		});
	});

	it("opens the version that was sent, who wrote what, and how its maker stands", async () => {
		const { maker } = await setUp();
		const { reviewId } = await submitted(maker);
		await decide(maker, reviewId, {
			outcome: "rejected",
			reason: "health_claim",
		});
		const again = await submitted(maker, { name: "Exam week" });

		expect(await opened(maker, again.reviewId)).toMatchObject({
			maker: {
				delisted: 0,
				past: { approved: 0, changesAsked: 0, rejected: 1 },
				paused: false,
				profileId: maker.profileId,
				takenDown: 0,
				type: "user",
			},
			own: false,
			review: { state: "waiting" },
			version: {
				items: [
					{ draftedBy: "maker", keptFlags: [], name: "Walk" },
					{ name: "Call a friend" },
					{ name: "Make tea" },
				],
				name: "Exam week",
				needs: [{ label: "Exams", slug: "exams" }],
			},
		});
		expect(await opened(maker, "nope")).toBeNull();
	});
});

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
		expect(await edit(maker, kitId, "Something else")).toBe("not editable");
	});

	it("keeps the piece of theirs they agreed to send", async () => {
		const { maker } = await setUp();
		const pieceId = await ownPiece(maker);
		const { kitId, reviewId } = await submitted(maker, {
			items: [
				plain("My calm one", { contentKey: pieceId, kind: "piece" } as never),
				plain("Walk"),
				plain("Make tea"),
			],
		});

		await decide(maker, reviewId);

		const kit = await maker.root.run((ctx) => ctx.db.get("kits", kitId));
		expect(kit?.agreedPieces).toEqual([pieceId]);
	});

	it("keeps a link-only kit's link, which now shows the full page", async () => {
		const { maker, other } = await setUp();
		const kitId = await made(maker);
		const shareId = await sentLink(maker, kitId);
		expect(await pageOf(other, { shareId })).toMatchObject({
			kind: "link_only",
		});
		await submit(maker, kitId);
		const [row] = await admin(maker).query(api.admin.kits.listQueue, {});

		await decide(maker, row?.id as Id<"kit_reviews">);

		expect(await pageOf(other, { shareId })).toMatchObject({
			kind: "shelf",
			kit: { maker: { credit: { campus: "KNUST", firstName: "Efua" } } },
		});
		expect(await sentLink(other, kitId)).toBe(shareId);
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

	it("needs a reason the maker can read, a note that fits, and the rules as they are now", async () => {
		const { maker } = await setUp();
		const { reviewId } = await submitted(maker);
		await expectCode(
			() => decide(maker, reviewId, { outcome: "rejected" }),
			"reason_needed"
		);
		await expectCode(
			() =>
				decide(maker, reviewId, {
					note: "  ",
					outcome: "changes_asked",
					reason: "something_else",
				}),
			"reason_needed"
		);
		await expectCode(
			() => decide(maker, reviewId, { note: "x".repeat(501) }),
			"invalid_args"
		);
		await expectCode(
			() => decide(maker, reviewId, { rulesVersion: "0" }),
			"rules_changed"
		);
		expect((await opened(maker, reviewId))?.review.state).toBe("waiting");
	});

	it("happens once, and not on a kit its maker took back", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await decide(maker, reviewId, {
			outcome: "changes_asked",
			reason: "names_person",
		});
		await expectCode(() => decide(maker, reviewId), "review_decided");

		await edit(maker, kitId, "Walk far");
		await submit(maker, kitId);
		const [row] = await admin(maker).query(api.admin.kits.listQueue, {});
		await maker.t.mutation(api.kits.review.takeBack, { kitId });
		await expectCode(
			() => decide(maker, row?.id as Id<"kit_reviews">),
			"review_not_found"
		);
		expect(await pageOf(maker, { kitId })).toMatchObject({ canEdit: true });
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

	it("to reject is final: not offered again, whatever changes", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		expect(await pageOf(maker, { kitId })).not.toHaveProperty("canSubmit");
		await decide(maker, reviewId, {
			outcome: "rejected",
			reason: "names_person",
		});

		const page = await pageOf(maker, { kitId });
		expect(page).toMatchObject({ canEdit: true });
		expect(page).not.toHaveProperty("canSubmit");
		expect(await starting(maker, kitId)).toMatchObject({ blocked: "rejected" });
		expect(
			await submit(maker, kitId, { credit: { firstName: "Ama" } })
		).toMatchObject({ code: "rejected" });
	});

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

	it("on how they're shown is answered by changing that alone", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await decide(maker, reviewId, {
			note: "Use a first name",
			outcome: "changes_asked",
			reason: "names_person",
		});

		expect(await starting(maker, kitId)).toMatchObject({
			blocked: "already_reviewed",
			creditHelps: true,
		});
		expect(
			await submit(maker, kitId, { credit: { firstName: "Ama" } })
		).toEqual({ ok: true });
	});

	it("still stands once a later try is taken back", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await decide(maker, reviewId, {
			outcome: "changes_asked",
			reason: "fasting",
		});
		await edit(maker, kitId, "Walk far");
		vi.setSystemTime(NOW + HOUR);
		await submit(maker, kitId);
		await maker.t.mutation(api.kits.review.takeBack, { kitId });

		expect(await maker.t.query(api.kits.mine.made, {})).toMatchObject([
			{ state: "changes_asked" },
		]);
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

	it("keeps one taken back, as staff saw it and no newer", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await maker.t.mutation(api.kits.review.takeBack, { kitId });
		await edit(maker, kitId, "Text Kofi");

		expect((await list(maker)).kits).toMatchObject([
			{ id: kitId, state: "taken_back" },
		]);
		const page = await admin(maker).query(api.admin.kits.get, { kitId });
		expect(page).toMatchObject({
			maker: { past: { approved: 0, changesAsked: 0, rejected: 0 } },
			reviews: [],
			takenBack: [{ id: reviewId, state: "taken_back" }],
			versions: [{ number: 1 }],
		});
		expect(JSON.stringify(page)).not.toContain("Kofi");
		expect(await admin(maker).query(api.admin.kits.listQueue, {})).toEqual([]);
	});

	it("shows every decision, however often it was sent and taken back since", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await decide(maker, reviewId, {
			outcome: "changes_asked",
			reason: "names_person",
		});
		await maker.root.run(async (ctx) => {
			const row = await ctx.db.get("kit_reviews", reviewId);
			const { _creationTime, _id, decidedAt, reason, ...sent } =
				row as NonNullable<typeof row>;
			await Promise.all(
				Array.from({ length: 60 }, (_, at) =>
					ctx.db.insert("kit_reviews", {
						...sent,
						state: "taken_back",
						submittedAt: NOW + at + 1,
					})
				)
			);
		});

		const page = await admin(maker).query(api.admin.kits.get, { kitId });
		expect(page?.reviews).toMatchObject([
			{ id: reviewId, state: "changes_asked" },
		]);
		expect(page?.takenBack).toHaveLength(50);
		expect(page?.state).toBe("changes_asked");
	});

	it("still finds the version that was sent under any number of unsent ones", async () => {
		const { maker } = await setUp();
		const kitId = await made(maker, { name: "Shared once" });
		await sentLink(maker, kitId);
		await maker.root.run(async (ctx) => {
			const sent = await ctx.db
				.query("kit_versions")
				.withIndex("by_kit_and_number", (q) => q.eq("kitId", kitId))
				.first();
			if (!sent) {
				throw new Error("no version");
			}
			const { _creationTime, _id, sentAt, ...words } = sent;
			for (let number = 2; number <= 60; number += 1) {
				await ctx.db.insert("kit_versions", { ...words, number });
			}
		});

		expect((await list(maker)).kits).toMatchObject([{ id: kitId }]);
		const page = await admin(maker).query(api.admin.kits.get, { kitId });
		expect(page?.versions.map(({ number }) => number)).toEqual([1]);
	});

	it("shows a kit's versions and its reviews, newest first", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await decide(maker, reviewId, {
			outcome: "changes_asked",
			reason: "fasting",
		});
		await edit(maker, kitId, "Walk far");
		vi.setSystemTime(NOW + HOUR);
		await submit(maker, kitId);
		const [row] = await admin(maker).query(api.admin.kits.listQueue, {});
		await decide(maker, row?.id as Id<"kit_reviews">);

		expect(
			await admin(maker).query(api.admin.kits.get, { kitId })
		).toMatchObject({
			maker: { past: { approved: 1, changesAsked: 1 } },
			reviews: [
				{ state: "approved" },
				{ reason: "fasting", state: "changes_asked" },
			],
			shelf: "listed",
			versions: [
				{ live: true, number: 2 },
				{ live: false, number: 1 },
			],
		});
	});
});
