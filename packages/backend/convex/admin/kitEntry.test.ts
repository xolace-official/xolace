// @vitest-environment edge-runtime
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	admin,
	decide,
	KIT,
	NOW,
	ownPiece,
	pageOf,
	plain,
	setUp,
	submitted,
} from "../kits/review.helpers";
import { expectCode } from "../test/fixtures.helpers";
import type { SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";

/**
 * Partner and team kits, entered by an admin (#1246): what entering one saves,
 * who may approve it, how a new version goes up, and taking one off the shelf.
 */

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../posthog", () => ({
	posthog: { capture: () => Promise.resolve() },
}));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragFake(store));
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
/** A maker's own kit gets through its word check: what's flagged is `review.test.ts`'s. */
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

beforeEach(() => {
	store.clear();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

type EnterArgs = FunctionArgs<typeof api.admin.kitEntry.enter>;

const PARTNER = {
	approvedOn: "2026-12-18",
	keptAt: "Partners folder, Campus Care letter",
	name: "Campus Care",
	timezone: "Africa/Accra",
};

const ENTERED_BY = 7;
const REVIEWER = 9;

const enter = (u: SeededUser, more: Partial<EnterArgs> = {}, n = ENTERED_BY) =>
	admin(u, n).mutation(api.admin.kitEntry.enter, {
		...KIT,
		needs: ["exams"],
		partner: PARTNER,
		...more,
	});

type VersionArgs = FunctionArgs<typeof api.admin.kitEntry.enterVersion>;

/** A new version of an entered kit, from the last one saved. */
async function enterVersion(
	u: SeededUser,
	kitId: Id<"kits">,
	more: Partial<VersionArgs> = {},
	n = ENTERED_BY
) {
	const kit = await admin(u, n).query(api.admin.kits.get, { kitId });
	const saved = kit?.versions[0];
	if (!saved) {
		throw new Error("no version to start from");
	}
	return await admin(u, n).mutation(api.admin.kitEntry.enterVersion, {
		coverKey: saved.coverKey,
		forWhen: saved.forWhen,
		from: saved.id,
		items: saved.items.map(({ itemKey, name }) => plain(name, { itemKey })),
		kitId,
		name: saved.name,
		needs: saved.needs.map(({ slug }) => slug),
		partner: kit.maker.type === "partner" ? PARTNER : undefined,
		...more,
	});
}

const withdraw = (u: SeededUser, kitId: Id<"kits">, n = REVIEWER) =>
	admin(u, n).mutation(api.admin.kitEntry.withdraw, { kitId });

const kitDoc = (u: SeededUser, kitId: Id<"kits">) =>
	u.root.run((ctx) => ctx.db.get("kits", kitId));

/** Entered by one admin, approved by another. */
async function listed(u: SeededUser, more: Partial<EnterArgs> = {}) {
	const entered = await enter(u, more);
	await decide(u, entered.reviewId);
	return entered.kitId;
}

const audits = (u: SeededUser) =>
	u.root.run(async (ctx) =>
		(await ctx.db.query("admin_audit_log").collect()).map(
			({ action, adminClerkUserId, kitId }) => ({
				action,
				adminClerkUserId,
				kitId,
			})
		)
	);

describe("entering a kit", () => {
	it("is refused to the admin who entered it, and listed by another with the partner's credit", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await enter(maker);

		await expectCode(() => decide(maker, reviewId, {}, ENTERED_BY), "own_kit");
		expect(await pageOf(maker, { kitId })).toEqual({ kind: "closed" });

		await decide(maker, reviewId);
		const page = await pageOf(maker, { kitId });
		expect(page).toMatchObject({
			isMaker: false,
			kind: "shelf",
			kit: {
				maker: {
					credit: { kind: "partner", name: "Campus Care" },
					type: "partner",
				},
				name: "Exam night",
			},
		});
		const kit = await kitDoc(maker, kitId);
		expect(kit).toMatchObject({ listedAt: NOW, shelf: "listed" });
		expect(kit).not.toHaveProperty("makerUserId");
	});

	it("keeps the partner's written approval for the reviewer, and an audit row of who entered it", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await enter(maker);

		const open = await admin(maker).query(api.admin.kits.openReview, {
			reviewId,
		});
		expect(open).toMatchObject({
			own: false,
			review: {
				credit: { kind: "partner", name: "Campus Care" },
				partnerApproval: {
					approvedOn: "2026-12-18",
					keptAt: "Partners folder, Campus Care letter",
				},
			},
		});
		expect(await audits(maker)).toEqual([
			{ action: "kit_enter", adminClerkUserId: "user_test_7", kitId },
		]);
	});

	it("credits a team kit to the team", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker, { partner: undefined });
		expect(await pageOf(maker, { kitId })).toMatchObject({
			kit: { maker: { credit: { kind: "team" }, type: "team" } },
		});
	});

	it.each<[string, Partial<EnterArgs>, string]>([
		[
			"a partner with no name",
			{ partner: { ...PARTNER, name: " " } },
			"invalid_args",
		],
		[
			"an approval with no place it's kept",
			{ partner: { ...PARTNER, keptAt: "" } },
			"invalid_args",
		],
		[
			"an approval dated tomorrow",
			{ partner: { ...PARTNER, approvedOn: "2026-12-21" } },
			"invalid_args",
		],
		[
			"an approval dated on no real day",
			{ partner: { ...PARTNER, approvedOn: "2026-02-31" } },
			"invalid_args",
		],
		["a need the shelf doesn't have", { needs: ["nope"] }, "invalid_args"],
		["too few items", { items: [plain("Walk")] }, "invalid_args"],
		[
			"an exercise that isn't there",
			{
				items: [
					plain("Walk"),
					plain("Tea"),
					plain("Breathe", {
						contentKey: "no_such_exercise",
						kind: "exercise",
					}),
				],
			},
			"content_unavailable",
		],
	])("refuses %s, and keeps nothing", async (_, more, code) => {
		const { maker } = await setUp();
		await expectCode(() => enter(maker, more), code);
		expect(await audits(maker)).toEqual([]);
	});

	it("takes an approval dated today where the admin is, though it's still yesterday in UTC", async () => {
		const { maker } = await setUp();
		await enter(maker, {
			partner: {
				...PARTNER,
				approvedOn: "2026-12-21",
				timezone: "Pacific/Kiritimati",
			},
		});
		expect(await audits(maker)).toHaveLength(1);
	});

	it("refuses someone's own piece: a team kit has no maker to give it", async () => {
		const { maker } = await setUp();
		const contentKey = await ownPiece(maker);
		await expectCode(
			() =>
				enter(maker, {
					items: [
						plain("Walk"),
						plain("Tea"),
						plain("Listen", { contentKey, kind: "piece" }),
					],
				}),
			"content_unavailable"
		);
	});
});

const exercise = (u: SeededUser, title: string, active = true) =>
	u.root.run((ctx) =>
		ctx.db.insert("exercises", {
			active,
			createdAt: NOW,
			estimatedMinutes: 3,
			intensityRange: { max: 10, min: 0 },
			steps: [],
			targetEmotions: [],
			title,
			type: "breathing",
			updatedAt: NOW,
		})
	);

describe("what an entered kit can open", () => {
	it("is offered by stable key, without what's switched off", async () => {
		const { maker } = await setUp();
		await exercise(maker, "box_breathing");
		await exercise(maker, "old_one", false);
		const content = await admin(maker).query(api.admin.kitEntry.content, {});
		expect(content.exercise).toEqual([
			{ key: "box_breathing", name: "Box breathing" },
		]);
		expect(content.xolacer).toContainEqual({
			key: "grief",
			name: "Grief & loss",
		});
	});

	it("goes back to another admin than the one who entered it when it's gone", async () => {
		const { maker } = await setUp();
		const id = await exercise(maker, "box_breathing");
		const kitId = await listed(maker, {
			items: [
				plain("Walk"),
				plain("Tea"),
				plain("Breathe", { contentKey: "box_breathing", kind: "exercise" }),
			],
		});
		await maker.root.run((ctx) =>
			ctx.db.patch("exercises", id, { active: false })
		);
		await maker.root.mutation(internal.kits.goneContent.sweep, {});

		const reviewId = (await kitDoc(maker, kitId))?.contentReviewId;
		if (!reviewId) {
			throw new Error("no content review");
		}
		await expectCode(() => decide(maker, reviewId, {}, ENTERED_BY), "own_kit");
		await decide(maker, reviewId);
		expect(await kitDoc(maker, kitId)).toMatchObject({ shelf: "listed" });
	});
});

describe("a new version of an entered kit", () => {
	it("waits for another admin while the kit stays on the shelf as it was", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await other.t.mutation(api.kits.install.add, { kitId });

		const { reviewId } = await enterVersion(maker, kitId, {
			name: "Exam week",
		});
		expect(await pageOf(maker, { kitId })).toMatchObject({
			kit: { name: "Exam night", version: 1 },
		});
		await expectCode(() => decide(maker, reviewId, {}, ENTERED_BY), "own_kit");
		const before = await pageOf(other, { kitId });

		await decide(maker, reviewId);
		const after = await pageOf(maker, { kitId });
		expect(after).toMatchObject({ kit: { name: "Exam week", version: 2 } });
		// The same items, so a copy keeps what each one earned.
		const keys = (page: typeof after) =>
			page.kind === "closed" ? [] : page.kit.items.map((i) => i.itemKey);
		expect(keys(after)).toEqual(keys(before));
		expect((await audits(maker)).map(({ action }) => action)).toEqual([
			"kit_enter",
			"kit_enter",
		]);
	});

	it("goes up after changes were asked for, by the same way in", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await enter(maker);
		await decide(maker, reviewId, {
			outcome: "changes_asked",
			reason: "health_claim",
		});
		const next = await enterVersion(maker, kitId, { name: "Exam week" });
		await decide(maker, next.reviewId);
		expect(await pageOf(maker, { kitId })).toMatchObject({
			kit: { name: "Exam week" },
		});
	});

	it("is refused when it says what was just rejected, whoever sends it", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await enter(maker);
		await decide(maker, reviewId, {
			outcome: "rejected",
			reason: "health_claim",
		});

		await expectCode(() => enterVersion(maker, kitId), "unchanged");
		await expectCode(
			() => enterVersion(maker, kitId, {}, REVIEWER),
			"unchanged"
		);
		await enterVersion(maker, kitId, { name: "Exam week" });
	});

	it("can't be approved by the admin whose words another one sent again", async () => {
		const { maker } = await setUp();
		const { kitId } = await enter(maker);
		await withdraw(maker, kitId);
		const again = await enterVersion(maker, kitId, {}, REVIEWER);

		await expectCode(
			() => decide(maker, again.reviewId, {}, ENTERED_BY),
			"own_kit"
		);
		await expectCode(() => decide(maker, again.reviewId), "own_kit");
		await decide(maker, again.reviewId, {}, 11);
	});

	it("takes the place of one still waiting, which can't be approved any more", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await enter(maker);
		const next = await enterVersion(maker, kitId, { name: "Exam week" });
		await expectCode(() => decide(maker, reviewId), "review_not_found");
		const queue = await admin(maker).query(api.admin.kits.listQueue, {});
		expect(queue.map(({ id }) => id)).toEqual([next.reviewId]);
	});

	it("is refused on what's listed already, on a version someone followed, and on a maker's own kit", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		await expectCode(() => enterVersion(maker, kitId), "unchanged");

		const first = (await kitDoc(maker, kitId))?.liveVersionId;
		await enterVersion(maker, kitId, { name: "Exam week" });
		await expectCode(
			() => enterVersion(maker, kitId, { from: first, name: "Exam month" }),
			"changed"
		);

		const theirs = await submitted(maker);
		await expectCode(
			() => enterVersion(maker, theirs.kitId, { name: "Not yours" }),
			"not_entered"
		);
	});
});

describe("the needs of a new version", () => {
	const setUpNeeds = async () => {
		const users = await setUp();
		await admin(users.maker).mutation(api.admin.kitShelf.addNeed, {
			label: "Sleep",
			slug: "sleep",
		});
		return users;
	};
	const needsOn = async (u: SeededUser, kitId: Id<"kits">) => {
		const page = await pageOf(u, { kitId });
		return page.kind === "closed"
			? null
			: page.kit.needs.map(({ slug }) => slug);
	};
	const opened = (u: SeededUser, reviewId: Id<"kit_reviews">) =>
		admin(u).query(api.admin.kits.openReview, { reviewId });
	const hide = (u: SeededUser, slug: string) =>
		admin(u).mutation(api.admin.kitShelf.updateNeed, { active: false, slug });
	const retag = (u: SeededUser, kitId: Id<"kits">, needs: string[]) =>
		admin(u).mutation(api.admin.kitShelf.retagKit, { kitId, needs });

	it("can change alone after a kit was turned down, and are what it's listed under", async () => {
		const { maker } = await setUpNeeds();
		const { kitId, reviewId } = await enter(maker);
		await decide(maker, reviewId, {
			outcome: "changes_asked",
			reason: "health_claim",
		});

		const next = await enterVersion(maker, kitId, { needs: ["sleep"] });
		expect(await opened(maker, next.reviewId)).toMatchObject({
			version: { needs: [{ slug: "sleep" }] },
		});
		await decide(maker, next.reviewId);
		expect(await needsOn(maker, kitId)).toEqual(["sleep"]);
	});

	it("wait for another admin on a listed kit, who sees what they were", async () => {
		const { maker } = await setUpNeeds();
		const kitId = await listed(maker);
		const { reviewId } = await enterVersion(maker, kitId, {
			needs: ["sleep"],
		});

		expect(await needsOn(maker, kitId)).toEqual(["exams"]);
		expect(await opened(maker, reviewId)).toMatchObject({
			diff: { items: [], needs: [{ slug: "exams" }] },
			version: { needs: [{ slug: "sleep" }] },
		});
		const rows = await maker.root.run((ctx) =>
			ctx.db.query("admin_audit_log").collect()
		);
		expect(rows.map(({ kitNeeds }) => kitNeeds)).toEqual([
			undefined,
			{ from: ["exams"], to: ["sleep"] },
		]);

		await decide(maker, reviewId);
		expect(await needsOn(maker, kitId)).toEqual(["sleep"]);
	});

	it("follow a re-tag made while it waits, so approving it doesn't undo that", async () => {
		const { maker } = await setUpNeeds();
		const kitId = await listed(maker);
		const { reviewId } = await enterVersion(maker, kitId, {
			name: "Exam week",
		});
		await retag(maker, kitId, ["sleep"]);
		await decide(maker, reviewId);
		expect(await needsOn(maker, kitId)).toEqual(["sleep"]);
	});

	it("follow a re-tag made after changes were asked for, too", async () => {
		const { maker } = await setUpNeeds();
		const kitId = await listed(maker);
		const { reviewId } = await enterVersion(maker, kitId, {
			name: "Exam week",
		});
		await decide(maker, reviewId, {
			outcome: "changes_asked",
			reason: "health_claim",
		});
		await retag(maker, kitId, ["sleep"]);

		// Starts from the needs the last version has, as the form does.
		const next = await enterVersion(maker, kitId, { name: "Exam month" });
		await decide(maker, next.reviewId);
		expect(await needsOn(maker, kitId)).toEqual(["sleep"]);
	});

	it("may keep one the kit is under that was hidden since, marked so for staff", async () => {
		const { maker } = await setUpNeeds();
		const kitId = await listed(maker);
		await hide(maker, "exams");

		const { reviewId } = await enterVersion(maker, kitId, {
			name: "Exam week",
		});
		const open = await opened(maker, reviewId);
		expect(open?.version.needs).toEqual([
			{ hidden: true, label: "Exams", slug: "exams" },
		]);
		expect(open?.diff).not.toHaveProperty("needs");
		await decide(maker, reviewId);
		expect((await kitDoc(maker, kitId))?.needs).toEqual(["exams"]);

		const next = await enterVersion(maker, kitId, { needs: ["sleep"] });
		expect((await opened(maker, next.reviewId))?.diff?.needs).toEqual([
			{ hidden: true, label: "Exams", slug: "exams" },
		]);
	});

	it("are one to three, and no hidden one the kit isn't under", async () => {
		const { maker } = await setUpNeeds();
		const { kitId } = await enter(maker);
		await hide(maker, "sleep");
		for (const needs of [["sleep"], [], ["exams", "exams"]]) {
			await expectCode(
				() => enterVersion(maker, kitId, { name: "Exam week", needs }),
				"invalid_args"
			);
		}
	});
});

describe("withdrawing a team or partner kit", () => {
	it("takes it off the shelf and closes its link; copies stay, by a former maker", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await other.t.mutation(api.kits.install.add, { kitId });
		const link = await other.t.action(api.kits.share.link, { kitId });
		const shareId = link.ok ? link.url.split("/").pop() : "";

		await withdraw(maker, kitId);

		expect(await pageOf(maker, { kitId })).toEqual({ kind: "closed" });
		expect(await pageOf(maker, { shareId })).toEqual({ kind: "closed" });
		expect(await pageOf(other, { kitId })).toMatchObject({
			kind: "shelf",
			kit: { maker: { credit: { kind: "former" } } },
		});
		expect((await audits(maker)).at(-1)).toEqual({
			action: "kit_withdraw",
			adminClerkUserId: "user_test_9",
			kitId,
		});
		// A new version puts it back, with the partner's name.
		const { reviewId } = await enterVersion(maker, kitId, { name: "Again" });
		await decide(maker, reviewId);
		expect(await pageOf(other, { kitId })).toMatchObject({
			kit: { maker: { credit: { kind: "partner", name: "Campus Care" } } },
		});
	});

	it("calls off an entry that waits, and refuses a maker's kit or one that's off already", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await enter(maker);
		await withdraw(maker, kitId);
		await expectCode(() => decide(maker, reviewId), "review_not_found");
		await expectCode(() => withdraw(maker, kitId), "not_listed");

		const theirs = await submitted(maker);
		await decide(maker, theirs.reviewId);
		await expectCode(() => withdraw(maker, theirs.kitId), "not_entered");
	});
});
