// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { PieceWordsCheck } from "../ai/pieces/check";
import { rateLimiter } from "../lib/rateLimits";
import { expectCode } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import {
	add,
	addByLink,
	admin,
	decide,
	edit,
	KIT,
	listed,
	made,
	NOW,
	ownPiece,
	pageOf,
	plain,
	remixed,
	removeCopy,
	setUp,
	starting,
	submit,
	submitted,
} from "./review.helpers";

/**
 * A kit once it has been decided on (#1245): new versions of one that's on the
 * shelf, appeals, and what happens when something it opens is gone. From its
 * maker's side, a holder's and the reviewer's.
 */

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../posthog", () => ({
	posthog: { capture: () => Promise.resolve() },
}));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragFake(store));
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
/** What the wording read flags; nothing, unless a test says. */
const wording = vi.hoisted(() => ({ flagged: [] as number[] }));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: () =>
				Promise.resolve({
					content: [{ text: JSON.stringify(wording), type: "text" }],
					id: crypto.randomUUID(),
					usage: { input_tokens: 500, output_tokens: 20 },
				}),
		},
	}),
}));

/** The safety check: `says` for words that hold `about`, a pass for the rest. */
const care = vi.hoisted(() => ({
	about: "never",
	says: { kind: "pass" } as PieceWordsCheck,
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: (parts: string[]) =>
		Promise.resolve(
			parts.join("\n").includes(care.about) ? care.says : { kind: "pass" }
		),
}));

beforeEach(() => {
	care.about = "never";
	care.says = { kind: "pass" };
	wording.flagged = [];
	store.clear();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

/** The person and number in `PERSONAL`. */
const KOFI = /Kofi|024 123/;

const settle = (u: SeededUser) =>
	u.root.finishAllScheduledFunctions(vi.runAllTimers);

const kitRow = (u: SeededUser, kitId: Id<"kits">) =>
	u.root.run((ctx) => ctx.db.get("kits", kitId));

/** The version of a kit its maker last saved. */
const savedId = async (u: SeededUser, kitId: Id<"kits">) => {
	const kit = await kitRow(u, kitId);
	return kit?.pendingVersionId ?? kit?.liveVersionId ?? "";
};

const reviews = (u: SeededUser) =>
	u.root.run((ctx) => ctx.db.query("kit_reviews").collect());

const waitingOn = async (u: SeededUser, kitId: Id<"kits">) => {
	const id = (await kitRow(u, kitId))?.pendingReviewId;
	if (!id) {
		throw new Error("nothing waits");
	}
	return id;
};

const stateOf = async (u: SeededUser) =>
	(await u.t.query(api.kits.mine.made, {}))?.map(({ state }) => state);

/** The one kit they've installed, as Your kits lists it. */
const mine = async (u: SeededUser) =>
	(await u.t.query(api.kits.mine.list, {}))?.installed[0];

/** Every send the day allows. */
async function useUpSubmits(u: SeededUser) {
	for (let sent = 0; sent < 10; sent += 1) {
		await u.root.run((ctx) =>
			rateLimiter.limit(ctx, "kitSubmit", { key: u.profileId })
		);
	}
}

const kinds = async (u: SeededUser) =>
	(await u.t.query(api.kits.notices.list, {})).map(({ kind }) => kind);

/** A kit's page as someone sees it, open. */
async function shown(u: SeededUser, kitId: Id<"kits">) {
	const page = await pageOf(u, { kitId });
	if (page.kind === "closed") {
		throw new Error("closed");
	}
	return page;
}

const firstItem = async (u: SeededUser, kitId: Id<"kits">) =>
	(await shown(u, kitId)).kit.items[0]?.name;

const raised = (u: SeededUser) =>
	u.root.run((ctx) => ctx.db.query("escalation_events").collect());

const offered = (u: SeededUser, installId: Id<"kit_installs">) =>
	u.t.query(api.kits.install.updateSummary, { installId });

const appeal = (
	u: SeededUser,
	kitId: string,
	note = "It says sleep, not cure"
) => u.t.action(api.kits.review.appeal, { kitId, note });

const reject = (u: SeededUser, reviewId: Id<"kit_reviews">, n?: number) =>
	decide(
		u,
		reviewId,
		{ note: "Title says cure", outcome: "rejected", reason: "health_claim" },
		n
	);

const opened = (u: SeededUser, reviewId: string, n = 9) =>
	admin(u, n).query(api.admin.kits.openReview, { reviewId });

describe("a new version of a kit on the shelf", () => {
	it("is its maker's alone until Xolace approves it, then everyone's who has the kit", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		const live = (await kitRow(maker, kitId))?.liveVersionId;
		const installId = await add(other, kitId);

		vi.setSystemTime(NOW + 1000);
		expect(await edit(maker, kitId, "Walk far")).toEqual({ ok: true });

		// Saved and not sent: nothing waits, and nobody else can tell.
		expect(await kitRow(maker, kitId)).toMatchObject({
			coverKey: "ember",
			liveVersionId: live,
			shelf: "listed",
		});
		expect((await kitRow(maker, kitId))?.pendingReviewId).toBeUndefined();
		expect(await firstItem(maker, kitId)).toBe("Walk far");
		expect(await shown(maker, kitId)).toMatchObject({
			canEdit: true,
			canSubmit: true,
			onShelf: true,
		});
		expect(await stateOf(maker)).toEqual(["listed"]);
		expect(await firstItem(other, kitId)).toBe("Walk");
		expect(await offered(other, installId)).toBeNull();

		expect(await starting(maker, kitId)).toMatchObject({ update: true });
		expect(await submit(maker, kitId)).toEqual({ ok: true });
		expect(await stateOf(maker)).toEqual(["update_in_review"]);
		expect(await shown(maker, kitId)).toMatchObject({
			review: { state: "update_waiting" },
		});
		expect(await edit(maker, kitId, "Walk back")).toBe("not editable");
		expect(await offered(other, installId)).toBeNull();
		expect(await firstItem(other, kitId)).toBe("Walk");

		vi.setSystemTime(NOW + 2000);
		await decide(maker, await waitingOn(maker, kitId));

		expect(await kitRow(maker, kitId)).toMatchObject({
			listedAt: NOW,
			shelf: "listed",
		});
		expect((await kitRow(maker, kitId))?.pendingVersionId).toBeUndefined();
		expect(await stateOf(maker)).toEqual(["listed"]);
		expect(await kinds(maker)).toEqual(["update_approved", "approved"]);
		const update = await offered(other, installId);
		expect(update?.items.map(({ change }) => change)).toEqual(["changed"]);
		// Reviewed, so they aren't asked to accept that it wasn't.
		expect(
			await other.t.mutation(api.kits.install.applyUpdate, {
				installId,
				version: update?.version ?? 0,
			})
		).toMatchObject({ ok: true });
		expect(await firstItem(other, kitId)).toBe("Walk far");
	});

	it("goes through every check a first one does", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		const pieceId = await ownPiece(maker);
		// The words already on the shelf have nothing to be reviewed for.
		expect(await submit(maker, kitId)).toEqual({
			code: "already_reviewed",
			ok: false,
		});

		await edit(maker, kitId, "Walk with poison");
		care.about = "poison";
		care.says = { kind: "content" } as PieceWordsCheck;
		expect(await submit(maker, kitId)).toEqual({ code: "content", ok: false });
		care.says = { kind: "crisis" };
		expect(await submit(maker, kitId)).toEqual({ code: "crisis", ok: false });
		care.about = "never";
		expect(
			await submit(maker, kitId, {
				consents: { everyone: true, health: false, licence: true },
			})
		).toEqual({ code: "consent", ok: false });
		wording.flagged = [1];
		expect(await submit(maker, kitId)).toMatchObject({ code: "kept_wording" });
		wording.flagged = [];

		const draft = await maker.t.query(api.kits.make.editing, {
			kitId,
			now: NOW,
		});
		await maker.t.mutation(api.kits.make.saveVersion, {
			...KIT,
			items: [
				...(draft?.items ?? [])
					.filter((item) => item.picked)
					.map(({ key: _, picked: __, ...item }) => item as never),
				{
					contentKey: pieceId,
					draftedBy: "maker",
					howToTell: "",
					kind: "piece",
					name: "My song",
					steps: [],
					whenToUse: "Late",
				} as never,
			],
			kitId,
			versionId: draft?.versionId ?? "",
		});
		expect(await starting(maker, kitId)).toMatchObject({ hasPiece: true });
		await maker.root.run((ctx) =>
			ctx.db.patch("pieces", pieceId, { state: "failed" } as never)
		);
		expect(await submit(maker, kitId)).toMatchObject({
			code: "content_unavailable",
		});
		expect(await reviews(maker)).toHaveLength(1);
	});

	it("turned down leaves the kit as it was, and the next one goes", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		const installId = await add(other, kitId);
		await edit(maker, kitId, "Cure your nerves");
		await submit(maker, kitId);

		await reject(maker, await waitingOn(maker, kitId));

		expect(await stateOf(maker)).toEqual(["listed"]);
		expect(await kinds(maker)).toEqual(["update_rejected", "approved"]);
		expect(await firstItem(other, kitId)).toBe("Walk");
		expect(await offered(other, installId)).toBeNull();
		const told = await shown(maker, kitId);
		expect(told).toMatchObject({
			canEdit: true,
			review: {
				canAppeal: true,
				reason: "health_claim",
				state: "update_rejected",
			},
		});
		// The same words again are what was turned down.
		expect("canSubmit" in told).toBe(false);
		expect(await submit(maker, kitId)).toEqual({
			code: "already_reviewed",
			ok: false,
		});
		// Their remix isn't a way round anything: the kit is still approved.
		const again = await starting(maker, await remixed(maker, kitId));
		expect(again).not.toBeNull();
		expect(again).not.toHaveProperty("blocked");

		await edit(maker, kitId, "Walk far");
		expect(await submit(maker, kitId)).toEqual({ ok: true });
		await decide(maker, await waitingOn(maker, kitId));
		expect((await offered(other, installId))?.items).toHaveLength(1);
	});
});

describe("an appeal", () => {
	it("asks another admin, once, with the first decision and the maker's note beside it", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await reject(maker, reviewId);
		expect(await starting(maker, kitId)).toMatchObject({
			blocked: "rejected",
			canAppeal: true,
		});

		expect(await appeal(maker, kitId)).toEqual({ ok: true });

		const second = await waitingOn(maker, kitId);
		expect(await stateOf(maker)).toEqual(["appeal"]);
		expect(await shown(maker, kitId)).toMatchObject({
			review: { state: "appeal_waiting" },
		});
		expect(
			await admin(maker).query(api.admin.kits.listQueue, {})
		).toMatchObject([{ appeal: true, id: second, rejectedIt: true }]);
		expect(await opened(maker, second, 8)).toMatchObject({
			first: {
				decidedBy: "user_test_9",
				note: "Title says cure",
				reason: "health_claim",
			},
			rejectedIt: false,
			review: { appeal: { note: "It says sleep, not cure" } },
		});

		await expectCode(() => decide(maker, second), "first_reviewer");
		await reject(maker, second, 8);

		// A second no is final.
		expect(await appeal(maker, kitId)).toEqual({ code: "closed", ok: false });
		const told = await shown(maker, kitId);
		expect(told).toMatchObject({ review: { state: "appeal_rejected" } });
		expect(told).not.toMatchObject({ review: { canAppeal: true } });
		expect(await kinds(maker)).toEqual(["appeal_rejected", "rejected"]);
		expect(await submit(maker, kitId)).toMatchObject({ code: "rejected" });
	});

	it("that's approved lists the version it was about, and keeps what they saved since", async () => {
		const { maker, other } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await reject(maker, reviewId);
		await edit(maker, kitId, "Walk far");
		await appeal(maker, kitId);

		await decide(maker, await waitingOn(maker, kitId), {}, 8);

		expect(await firstItem(other, kitId)).toBe("Walk");
		expect(await firstItem(maker, kitId)).toBe("Walk far");
		expect(await shown(maker, kitId)).toMatchObject({
			canSubmit: true,
			onShelf: true,
		});
	});

	it("is refused with nothing to appeal, for someone else's kit, without a note that fits, or beside a kit that waits", async () => {
		const { maker, other } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		const closed = { code: "closed", ok: false };
		expect(await appeal(maker, kitId)).toEqual(closed);
		await decide(maker, reviewId, {
			outcome: "changes_asked",
			reason: "health_claim",
		});
		expect(await appeal(maker, kitId)).toEqual(closed);

		await edit(maker, kitId, "Walk far");
		await submit(maker, kitId);
		await reject(maker, await waitingOn(maker, kitId));
		expect(await appeal(other, kitId)).toEqual(closed);
		for (const note of ["  ", "a".repeat(501)]) {
			expect(await appeal(maker, kitId, note)).toEqual({
				code: "invalid",
				ok: false,
			});
		}
		await submit(maker, await made(maker, { name: "Sunday dread" }));
		expect(await appeal(maker, kitId)).toEqual({
			code: "one_waiting",
			ok: false,
		});
		vi.stubEnv("KITS_ENABLED", "false");
		expect(await appeal(maker, kitId)).toEqual(closed);
	});

	it("whose note reads as a crisis, even at its end, isn't sent: the team hears and the app opens the care sheet", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await reject(maker, reviewId);
		care.about = "I can't go on";
		care.says = { kind: "crisis" };

		expect(
			await appeal(maker, kitId, `${"It helped me. ".repeat(33)}I can't go on`)
		).toEqual({ code: "crisis", ok: false });

		expect(await reviews(maker)).toHaveLength(1);
		expect(await raised(maker)).toMatchObject([{ source: "kit" }]);
	});

	it("whose note reads as a crisis is heard past the day's limit too", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await reject(maker, reviewId);
		await useUpSubmits(maker);
		expect(await appeal(maker, kitId)).toEqual({ code: "too_many", ok: false });
		care.about = "I can't go on";
		care.says = { kind: "crisis" };

		expect(await appeal(maker, kitId, "I can't go on")).toEqual({
			code: "crisis",
			ok: false,
		});
		expect(await raised(maker)).toHaveLength(1);
	});
});

describe("content that's gone from a kit on the shelf", () => {
	const breathing = (contentKey: string) =>
		plain(contentKey, { contentKey, kind: "exercise" } as never);
	const WITH_EXERCISES = {
		items: [plain("Walk"), breathing("One"), breathing("Two")],
	};
	/** The exercises a kit here can open. */
	const seedExercises = (u: SeededUser) =>
		u.root.run(async (ctx) => {
			for (const title of ["One", "Two", "Three"]) {
				await ctx.db.insert("exercises", {
					active: true,
					createdAt: NOW,
					estimatedMinutes: 2,
					intensityRange: { max: 10, min: 0 },
					steps: [],
					targetEmotions: [],
					title,
					type: "breathing",
					updatedAt: NOW,
				});
			}
		});
	const turn = (u: SeededUser, title: string, active: boolean) =>
		u.root.run(async (ctx) => {
			const exercise = await ctx.db
				.query("exercises")
				.withIndex("by_title", (q) => q.eq("title", title))
				.unique();
			if (exercise) {
				await ctx.db.patch("exercises", exercise._id, { active });
			}
		});
	const sweep = async (u: SeededUser) => {
		await u.root.mutation(internal.kits.goneContent.sweep, {});
		await settle(u);
	};
	const queue = (u: SeededUser) => admin(u).query(api.admin.kits.listQueue, {});
	const gone = async (u: SeededUser, kitId: Id<"kits">) =>
		(await shown(u, kitId)).kit.items
			.filter(({ unavailable }) => unavailable)
			.map(({ name }) => name);

	it("is marked in every copy, and brings the kit to the queue once", async () => {
		const { maker, other } = await setUp();
		await seedExercises(maker);
		const kitId = await listed(maker, WITH_EXERCISES);
		await add(other, kitId);
		await sweep(maker);
		expect(await queue(maker)).toEqual([]);

		await turn(maker, "One", false);
		expect(await gone(other, kitId)).toEqual(["One"]);
		await sweep(maker);
		await sweep(maker);
		await turn(maker, "Two", false);
		await sweep(maker);

		expect(await queue(maker)).toMatchObject([
			{
				appeal: false,
				dueAt: expect.any(Number),
				kind: "content_gone",
				own: false,
			},
		]);
		const [, review, ...more] = await reviews(maker);
		expect(more).toEqual([]);
		expect(review?.goneItems).toHaveLength(2);
		// Nobody sent it, so its maker isn't told, and may still change the kit.
		expect(await stateOf(maker)).toEqual(["listed"]);
		expect(await shown(maker, kitId)).toMatchObject({ canEdit: true });
		// The shelf keeps it, with what's gone marked.
		expect(await gone(other, kitId)).toEqual(["One", "Two"]);
	});
});

const stop = (u: SeededUser, kitId: Id<"kits">) =>
	u.t.mutation(api.kits.share.stop, { kitId, offShelf: true });

/** Removes the copy's first item and adds it back: the name it comes with. */
async function firstItemAgain(
	u: SeededUser,
	kitId: Id<"kits">,
	installId: Id<"kit_installs">
) {
	await restoreFirst(u, kitId, installId, { acknowledgedUnreviewed: true });
	return await firstItem(u, kitId);
}

async function restoreFirst(
	u: SeededUser,
	kitId: Id<"kits">,
	installId: Id<"kit_installs">,
	more: { acknowledgedUnreviewed?: true } = {}
) {
	const itemKey = (await shown(u, kitId)).kit.items[0]?.itemKey ?? "";
	await u.t.mutation(api.kits.install.removeItem, { installId, itemKey });
	return await u.t.mutation(api.kits.install.restoreItem, {
		...more,
		installId,
		itemKey,
	});
}

describe("a maker taking their kit off the shelf", () => {
	it("closes it and its link to everyone new; copies stay, unmarked, by a former maker", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		const installId = await add(other, kitId);
		const link = await other.t.action(api.kits.share.link, { kitId });
		const shareId = link.ok ? (link.url.split("/").pop() ?? "") : "";
		const friend = await asNewUser(3, maker.root);
		expect((await pageOf(friend, { shareId })).kind).toBe("shelf");

		expect(await stop(other, kitId)).toEqual({ code: "closed", ok: false });
		// A clean way out works with kits switched off.
		vi.stubEnv("KITS_ENABLED", "false");
		expect(await stop(maker, kitId)).toEqual({ ok: true });
		vi.unstubAllEnvs();

		expect(await pageOf(friend, { kitId })).toEqual({ kind: "closed" });
		expect(await pageOf(friend, { shareId })).toEqual({ kind: "closed" });
		const browse = await friend.t.query(api.kits.shelf.browse, {});
		expect(browse?.newest).toEqual([]);
		expect(await shown(other, kitId)).toMatchObject({
			canShare: false,
			kind: "shelf",
			kit: { maker: { credit: { kind: "former" } } },
		});
		expect(await firstItemAgain(other, kitId, installId)).toBe("Walk");
		expect(await stateOf(maker)).toEqual(["withdrawn"]);
	});

	it("calls off the update that waits, keeps it theirs alone, and lets them send the kit again", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		await edit(maker, kitId, "Walk far");
		await submit(maker, kitId);
		const reviewId = await waitingOn(maker, kitId);

		await stop(maker, kitId);

		await expectCode(() => decide(maker, reviewId), "review_not_found");
		expect(await firstItem(maker, kitId)).toBe("Walk far");
		expect(await firstItem(other, kitId)).toBe("Walk");
		expect(await stateOf(maker)).toEqual(["withdrawn"]);

		expect(await submit(maker, kitId)).toEqual({ ok: true });
		await decide(maker, await waitingOn(maker, kitId));
		expect(await shown(other, kitId)).toMatchObject({
			kit: { maker: { credit: { firstName: "Efua", kind: "person" } } },
		});
		expect((await mine(other))?.update).toBe(true);
	});

	it("keeps what they write after from staff, and a data wipe takes it", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		await stop(maker, kitId);
		await edit(maker, kitId, "Text Kofi");
		const staff = await admin(maker).query(api.admin.kits.get, { kitId });
		expect(staff?.versions).toHaveLength(1);
		expect(JSON.stringify(staff)).not.toMatch(KOFI);

		await maker.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: maker.profileId,
		});
		await settle(maker);
		expect(await firstItem(maker, kitId)).toBe("Walk");
	});
});

describe("a kit that's off the shelf with a link still open", () => {
	/** The same, by the way there is: a delisting. */
	const delist = (u: SeededUser, kitId: Id<"kits">) =>
		admin(u).mutation(api.admin.kitReports.delist, {
			kitId,
			note: "Take the claim out",
			reason: "health_claim",
		});

	it("shares nothing once delisted either, and says so", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		const sent = await other.t.action(api.kits.share.link, { kitId });
		if (!sent.ok) {
			throw new Error(`no link: ${sent.code}`);
		}
		const shareId = sent.url.split("/").at(-1) ?? "";
		expect(await pageOf(other, { shareId })).toMatchObject({ kind: "shelf" });
		await delist(maker, kitId);

		expect(await pageOf(other, { shareId })).toEqual({ kind: "closed" });
		expect(await maker.t.action(api.kits.share.link, { kitId })).toEqual({
			code: "closed",
			ok: false,
		});
		expect(await shown(maker, kitId)).toMatchObject({
			delisted: { by: "team" },
			kind: "shelf",
		});
		expect(await stateOf(maker)).toEqual(["delisted"]);
	});

	it("gives a removed item back only once a delisted kit is back, in the version the copy has", async () => {
		const { maker, other } = await setUp();
		const kitId = await made(maker);
		const installId = await addByLink(maker, other, kitId);
		await edit(maker, kitId, "Walk far");
		await submit(maker, kitId);
		await decide(maker, await waitingOn(maker, kitId));
		await other.t.mutation(api.kits.install.applyUpdate, {
			installId,
			version: 2,
		});
		const itemKey = (await shown(other, kitId)).kit.items[0]?.itemKey ?? "";
		await other.t.mutation(api.kits.install.removeItem, { installId, itemKey });
		await delist(maker, kitId);

		const again = () =>
			other.t.mutation(api.kits.install.restoreItem, { installId, itemKey });
		expect(await again()).toMatchObject({ code: "closed", ok: false });
		await admin(maker).mutation(api.admin.kitReports.relist, { kitId });
		expect(await again()).toMatchObject({ ok: true });
		expect(await firstItem(other, kitId)).toBe("Walk far");
	});
});

describe("erasing the maker of a kit on the shelf", () => {
	const wipe = (u: SeededUser) =>
		u.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: u.profileId,
		});
	const purge = async (u: SeededUser) => {
		await u.root.run((ctx) =>
			ctx.db.patch("users", u.userId, { accountStatus: "purging" })
		);
		await u.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: u.userId,
		});
	};

	/** A kit whose first item says things of theirs everywhere it can. */
	const PERSONAL = {
		items: [
			plain("Reach out", {
				action: { kind: "reach_out", slot: "Text Kofi" },
				howToTell: "Kofi makes me laugh",
				note: "Kofi got me through May",
				steps: ["Sit down", "Ring Kofi on 024 123 4567"],
				whenToUse: "When it all gets loud",
			}),
			plain("Breathe", { action: { kind: "timer", minutes: 5 } }),
			plain("Make tea"),
		],
	};
	const STRIPPED = {
		forWhen: KIT.forWhen,
		items: [
			{
				action: { kind: "reach_out", slot: "(removed)" },
				howToTell: "",
				name: "Reach out",
				steps: ["Sit down", "(removed)"],
				whenToUse: "When it all gets loud",
			},
			{ action: { kind: "timer", minutes: 5 }, name: "Breathe" },
			{ name: "Make tea" },
		],
		name: KIT.name,
	};
	const everyVersion = (u: SeededUser) =>
		u.root.run((ctx) => ctx.db.query("kit_versions").collect());

	it.each([
		["a data wipe", wipe, true],
		["account deletion", purge, false],
	])(
		"%s keeps a rejected first submission for staff, without what's personal in it",
		async (_, erase, keepsMaker) => {
			const { maker, other } = await setUp();
			const { kitId, reviewId } = await submitted(maker, PERSONAL);
			await reject(maker, reviewId);
			await edit(maker, kitId, "Text Ama");

			await erase(maker);
			await settle(maker);

			const [version, ...more] = await everyVersion(maker);
			expect(more).toEqual([]);
			expect(JSON.stringify(version)).not.toMatch(KOFI);
			const read = await opened(maker, reviewId);
			expect(read?.version).toMatchObject(STRIPPED);
			expect(read?.version.items[0]).not.toHaveProperty("note");
			expect(read?.review).toMatchObject({
				reason: "health_claim",
				state: "rejected",
			});
			const kit = await kitRow(maker, kitId);
			expect(kit?.makerUserId).toBeUndefined();
			expect(kit?.liveVersionId).toBeUndefined();
			expect(
				await admin(maker).query(api.admin.kits.get, { kitId })
			).toMatchObject({ state: "rejected", versions: [STRIPPED] });
			expect((await pageOf(other, { kitId })).kind).toBe("closed");
			if (keepsMaker) {
				expect((await pageOf(maker, { kitId })).kind).toBe("closed");
				expect(await stateOf(maker)).toEqual([]);
				expect(await starting(maker, kitId)).toBeNull();
				expect(await edit(maker, kitId, "Walk")).toBe("not editable");
			}
		}
	);

	it("keeps none of the words of a version rejected for naming someone", async () => {
		const { maker } = await setUp();
		const { reviewId } = await submitted(maker, {
			items: [
				plain("Text Kofi", {
					steps: ["Find Kofi"],
					whenToUse: "When Kofi is up",
				}),
				plain("Make tea"),
				plain("Nap"),
			],
			name: "Kofi's kit",
		});
		await decide(maker, reviewId, {
			outcome: "rejected",
			reason: "names_person",
		});
		await wipe(maker);
		await settle(maker);
		expect(JSON.stringify(await everyVersion(maker))).not.toMatch(KOFI);
		const kept = (await opened(maker, reviewId))?.version;
		expect(kept?.name).toBe("(removed)");
		expect(kept?.items[0]).toMatchObject({
			name: "(removed)",
			steps: ["(removed)"],
			whenToUse: "(removed)",
		});
	});

	it.each([
		["a phone number", "Ring 024 123 4567"],
		["a bare domain", "Message facebook.com/kofi.mensah"],
		["a link", "See https://example.org/kofi"],
	])(
		"keeps no title, step or when to use with %s in it, and the ones beside it",
		async (_, words) => {
			const { maker } = await setUp();
			const { reviewId } = await submitted(maker, {
				items: [
					plain(words),
					plain("Make tea", { steps: ["Boil water", words] }),
					plain("Nap", { whenToUse: words }),
				],
			});
			await reject(maker, reviewId);
			await wipe(maker);
			await settle(maker);
			const kept = (await opened(maker, reviewId))?.version;
			expect(kept?.items).toMatchObject([
				{ name: "(removed)" },
				{ name: "Make tea", steps: ["Boil water", "(removed)"] },
				{ name: "Nap", whenToUse: "(removed)" },
			]);
		}
	);

	it("keeps no words of an item whose names-a-person flag its maker kept, only of that one", async () => {
		const { maker } = await setUp();
		const { reviewId } = await submitted(maker, {
			items: [
				plain("Text Kofi", {
					steps: ["Find Kofi"],
					whenToUse: "When Kofi is up",
				}),
				plain("Make tea", { steps: ["Boil water"] }),
				plain("Nap"),
			],
		});
		await maker.root.run(async (ctx) => {
			const [version] = await ctx.db.query("kit_versions").collect();
			if (version) {
				await ctx.db.patch("kit_versions", version._id, {
					items: version.items.map((item, i) =>
						i === 0 ? { ...item, keptFlags: ["names_person"] } : item
					),
				});
			}
		});
		await reject(maker, reviewId);
		await wipe(maker);
		await settle(maker);
		const kept = (await opened(maker, reviewId))?.version;
		expect(JSON.stringify(kept)).not.toMatch(KOFI);
		expect(kept?.items[1]).toMatchObject({
			name: "Make tea",
			steps: ["Boil water"],
		});
	});

	it.each([
		["a data wipe", wipe, true, "listed"],
		// It withdraws the kit: whoever has it keeps it (#1246).
		["account deletion", purge, false, "none"],
	] as const)(
		"%s takes the version that waits and an appeal's words, and leaves the live one to whoever has it",
		async (_, erase, keepsMaker, shelf) => {
			const { maker, other } = await setUp();
			const kitId = await listed(maker);
			const live = (await kitRow(maker, kitId))?.liveVersionId;
			await add(other, kitId);
			await maker.t.mutation(api.kits.make.saveVersion, {
				...KIT,
				...PERSONAL,
				kitId,
				versionId: await savedId(maker, kitId),
			});
			await submit(maker, kitId);
			await reject(maker, await waitingOn(maker, kitId));
			await appeal(maker, kitId, "Kofi said it helped");
			await reject(maker, await waitingOn(maker, kitId), 8);
			await edit(maker, kitId, "Text Ama");
			await submit(maker, kitId);

			await erase(maker);
			await settle(maker);

			const kit = await kitRow(maker, kitId);
			expect(kit).toMatchObject({ liveVersionId: live, shelf });
			expect(kit?.pendingReviewId).toBeUndefined();
			expect(kit?.pendingVersionId).toBeUndefined();
			// The one they never got an answer on goes; what was decided on stays,
			// stripped of what's personal, and the live one is as it was.
			const versions = await everyVersion(maker);
			expect(versions).toHaveLength(2);
			expect(versions[0]?.items[0]).toMatchObject({
				name: "Walk",
				whenToUse: "When it all gets loud",
			});
			expect(versions[1]).toMatchObject(STRIPPED);
			expect(JSON.stringify(versions)).not.toMatch(KOFI);
			const left = await reviews(maker);
			for (const { _id } of left) {
				expect((await opened(maker, _id))?.version).toBeDefined();
			}
			// What the team decided stays, without a word of the maker's.
			expect(left.map(({ state }) => state)).toEqual([
				"approved",
				"rejected",
				"rejected",
			]);
			for (const review of left) {
				expect(review.appealNote).toBeUndefined();
				expect(review.note).toBeUndefined();
				expect(review.credit).toBeUndefined();
				expect(review.makerUserId !== undefined).toBe(keepsMaker);
			}
			expect(await firstItem(other, kitId)).toBe("Walk");
		}
	);

	it("a data wipe takes a kit shared by link back to what was sent, and keeps a rejected version for staff alone", async () => {
		const { maker, other } = await setUp();
		const kitId = await made(maker);
		await addByLink(maker, other, kitId);
		const sent = (await kitRow(maker, kitId))?.liveVersionId;
		await maker.t.mutation(api.kits.make.saveVersion, {
			...KIT,
			...PERSONAL,
			kitId,
			versionId: await savedId(maker, kitId),
		});
		await submit(maker, kitId);
		const reviewId = await waitingOn(maker, kitId);
		await reject(maker, reviewId);

		await wipe(maker);
		await settle(maker);

		expect((await kitRow(maker, kitId))?.liveVersionId).toBe(sent);
		expect(await firstItem(maker, kitId)).toBe("Walk");
		expect(await firstItem(other, kitId)).toBe("Walk");
		expect((await opened(maker, reviewId))?.version).toMatchObject(STRIPPED);
		// Nothing its maker can open has it: not the page, the editor, the list or
		// what they'd send.
		const theirs = [
			await shown(maker, kitId),
			await maker.t.query(api.kits.make.editing, { kitId, now: NOW }),
			await maker.t.query(api.kits.mine.made, {}),
			await starting(maker, kitId),
		];
		expect(theirs).not.toContain(null);
		expect(JSON.stringify(theirs)).not.toContain("Reach out");
		expect(JSON.stringify(theirs)).not.toMatch(KOFI);
	});

	it.each([
		["a data wipe leaves a review of gone content waiting", wipe, true],
		["account deletion ends one, with the kit off the shelf", purge, false],
	] as const)("%s", async (_, erase, waits) => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		const live = (await kitRow(maker, kitId))?.liveVersionId;
		const shareId = "d".repeat(24);
		await maker.root.run(async (ctx) => {
			const contentReviewId = await ctx.db.insert("kit_reviews", {
				dueAt: NOW,
				goneItems: ["k"],
				kind: "content_gone",
				kitId,
				makerType: "user",
				makerUserId: maker.profileId,
				state: "waiting",
				submittedAt: NOW,
				versionId: live as Id<"kit_versions">,
			});
			await ctx.db.patch("kits", kitId, { contentReviewId });
			await ctx.db.insert("kit_links", { createdAt: NOW, kitId, shareId });
		});

		await erase(maker);
		await settle(maker);

		const kind = waits ? "shelf" : "closed";
		expect((await pageOf(other, { kitId })).kind).toBe(kind);
		expect((await pageOf(other, { shareId })).kind).toBe(kind);
		expect(
			(await reviews(maker)).filter((r) => r.state === "waiting")
		).toHaveLength(waits ? 1 : 0);
	});
});

describe("a rejected kit", () => {
	it("has no way round it in a remix, also once the one between them is deleted", async () => {
		const { maker } = await setUp();
		const kitId = await made(maker);
		await submit(maker, kitId);
		await decide(maker, await waitingOn(maker, kitId), {
			note: "Not for the shelf",
			outcome: "rejected",
			reason: "something_else",
		});
		const between = await remixed(maker, kitId);
		const last = await remixed(maker, between);
		expect((await starting(maker, last))?.blocked).toBe("rejected");

		await removeCopy(maker, between);
		expect((await starting(maker, last))?.blocked).toBe("rejected");
		expect(await submit(maker, last)).toMatchObject({ code: "rejected" });
	});
});
