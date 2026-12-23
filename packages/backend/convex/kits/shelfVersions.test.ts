// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { PieceWordsCheck } from "../ai/pieces/check";
import { rateLimiter } from "../lib/rateLimits";
import { expectCode } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import { shownTools } from "./installItems";
import {
	add,
	addByLink,
	admin,
	decide,
	declareAge,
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

	it("leaves a copy of the one it replaces unmarked, also one listed before that was kept", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await add(other, kitId);
		const live = (await kitRow(maker, kitId))?.liveVersionId;
		await maker.root.run((ctx) =>
			ctx.db.patch("kit_versions", live as Id<"kit_versions">, {
				reviewedAt: undefined,
			})
		);
		await edit(maker, kitId, "Walk far");
		await submit(maker, kitId);
		await decide(maker, await waitingOn(maker, kitId));

		expect((await kitRow(maker, kitId))?.liveVersionId).not.toBe(live);
		expect(await firstItem(other, kitId)).toBe("Walk");
		expect(await shown(other, kitId)).toMatchObject({ kind: "shelf" });
		expect((await mine(other))?.kit).not.toHaveProperty("linkOnly");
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

	it("counts towards the day's limit", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		await edit(maker, kitId, "Walk far");
		await useUpSubmits(maker);

		expect(await submit(maker, kitId)).toEqual({ code: "too_many", ok: false });
	});

	it("saved back to the words on the shelf has nothing to send", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		await edit(maker, kitId, "Walk far");
		await edit(maker, kitId, "Walk");

		expect((await kitRow(maker, kitId))?.pendingVersionId).toBeUndefined();
		expect("canSubmit" in (await shown(maker, kitId))).toBe(false);
	});

	it("shows the reviewer what it changes, item by item, and nothing on a first one", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await submitted(maker, {
			items: [
				plain("Walk"),
				plain("Breathe", { action: { kind: "timer", minutes: 5 } }),
				plain("Make tea"),
				plain("Call a friend"),
			],
		});
		expect(await opened(maker, reviewId)).toMatchObject({
			diff: null,
			first: null,
		});
		await decide(maker, reviewId);

		const draft = await maker.t.query(api.kits.make.editing, {
			kitId,
			now: NOW,
		});
		// So the app says what saving does: only a review gets it to anyone else.
		expect(draft?.onShelf).toBe(true);
		const [walk, breathe, tea, call] = (draft?.items ?? [])
			.filter((item) => item.picked)
			.map(({ key: _, picked: __, ...item }) => item);
		await maker.t.mutation(api.kits.make.saveVersion, {
			...KIT,
			forWhen: "Exam week",
			items: [
				call,
				{ ...walk, name: "Walk far" },
				{ ...breathe, action: { kind: "timer", minutes: 10 } },
				plain("Nap"),
			] as never,
			kitId,
			versionId: draft?.versionId ?? "",
		});
		await submit(maker, kitId);

		const [row] = await admin(maker).query(api.admin.kits.listQueue, {});
		expect(row).toMatchObject({ appeal: false, kind: "update" });
		const shownDiff = (await opened(maker, row?.id ?? ""))?.diff;
		expect(shownDiff).toEqual({
			forWhen: KIT.forWhen,
			items: [
				{
					change: "changed",
					itemKey: walk?.itemKey,
					reworded: true,
					was: expect.objectContaining({ name: "Walk" }),
				},
				{
					actionChanged: true,
					change: "changed",
					itemKey: breathe?.itemKey,
					was: expect.objectContaining({
						action: { kind: "timer", minutes: 5 },
					}),
				},
				{ change: "added", itemKey: expect.any(String) },
				{
					change: "removed",
					itemKey: tea?.itemKey,
					was: expect.objectContaining({ name: "Make tea" }),
				},
			],
			reordered: true,
			since: 1,
		});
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

	it("that's approved is offered to whoever got a later version by link", async () => {
		const { maker, other } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await reject(maker, reviewId);
		await edit(maker, kitId, "Walk far");
		const installId = await addByLink(maker, other, kitId);
		await appeal(maker, kitId);
		await decide(maker, await waitingOn(maker, kitId), {}, 8);

		// The words they have were never reviewed, so they stay marked, by a first
		// name alone, though the kit is on the shelf now.
		expect(await shown(other, kitId)).toMatchObject({
			kind: "link_only",
			kit: { maker: { credit: { firstName: "Efua" } } },
		});
		expect((await shown(other, kitId)).kit.maker.credit).not.toHaveProperty(
			"campus"
		);
		expect((await mine(other))?.kit.linkOnly).toBe(true);
		// The ones that were are the newer version.
		const update = await offered(other, installId);
		expect(update).toMatchObject({ version: 3 });
		expect(update).not.toHaveProperty("linkOnly");
		await other.t.mutation(api.kits.install.applyUpdate, {
			installId,
			version: 3,
		});
		expect(await firstItem(other, kitId)).toBe("Walk");
		expect(await shown(other, kitId)).toMatchObject({
			kind: "shelf",
			kit: { maker: { credit: { campus: "KNUST" } } },
		});
		expect(await mine(other)).not.toHaveProperty("kit.linkOnly");

		// And what the maker saved in between goes up as newer still.
		await submit(maker, kitId);
		await decide(maker, await waitingOn(maker, kitId));
		expect(await offered(other, installId)).toMatchObject({ version: 4 });
	});

	it("isn't there once their data is wiped: the credit they agreed to is gone", async () => {
		const { maker, other } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await reject(maker, reviewId);
		// Someone has it by link, so a wipe keeps the kit.
		await addByLink(maker, other, kitId);
		await maker.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: maker.profileId,
		});
		await settle(maker);

		expect(await kitRow(other, kitId)).not.toBeNull();
		expect((await shown(maker, kitId)).review).not.toHaveProperty("canAppeal");
		expect(await appeal(maker, kitId)).toEqual({ code: "closed", ok: false });
	});

	it("leaves an item only an unchecked version had marked, after they take the checked one", async () => {
		const { maker, other } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await reject(maker, reviewId);
		const draft = await maker.t.query(api.kits.make.editing, {
			kitId,
			now: NOW,
		});
		await maker.t.mutation(api.kits.make.saveVersion, {
			...KIT,
			items: [
				...(draft?.items ?? []).map(
					({ key: _, picked: __, ...item }) => item as never
				),
				plain("Stretch"),
			],
			kitId,
			versionId: draft?.versionId ?? "",
		});
		const installId = await addByLink(maker, other, kitId);
		await appeal(maker, kitId);
		await decide(maker, await waitingOn(maker, kitId), {}, 8);
		await other.t.mutation(api.kits.install.applyUpdate, {
			installId,
			version: (await offered(other, installId))?.version ?? 0,
		});

		const marks = await other.root.run(async (ctx) => {
			const install = await ctx.db.get("kit_installs", installId);
			const ids = install?.items.map(({ toolId }) => toolId) ?? [];
			const tools = await Promise.all(
				ids.map((id) => ctx.db.get("memory_items", id))
			);
			const all = await shownTools(
				ctx,
				tools.filter((tool) => tool !== null)
			);
			return all.map(({ keptFromAi, tool }) => [
				tool.text,
				keptFromAi === true,
			]);
		});
		expect(marks).toHaveLength(4);
		expect(marks.filter(([, marked]) => marked)).toEqual([["Stretch", true]]);

		// The page and the card say so too, by a first name alone, until it goes.
		expect(await shown(other, kitId)).toMatchObject({ kind: "link_only" });
		expect((await shown(other, kitId)).kit.maker.credit).toEqual({
			firstName: "Efua",
			kind: "person",
		});
		expect((await mine(other))?.kit).toMatchObject({
			linkOnly: true,
			maker: { credit: { firstName: "Efua", kind: "person" } },
		});
		const page = await shown(other, kitId);
		const dropped = page.installed?.tools.find((tool) => tool.dropped);
		await other.t.mutation(api.kits.install.removeItem, {
			installId,
			itemKey: dropped?.itemKey ?? "",
		});
		expect(await shown(other, kitId)).toMatchObject({
			kind: "shelf",
			kit: { maker: { credit: { campus: "KNUST" } } },
		});
		expect((await mine(other))?.kit).not.toHaveProperty("linkOnly");
	});

	it("of an update is about that update: the kit stays listed either way", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await edit(maker, kitId, "Walk far");
		await submit(maker, kitId);
		await reject(maker, await waitingOn(maker, kitId));

		expect(await appeal(maker, kitId)).toEqual({ ok: true });
		expect(await firstItem(other, kitId)).toBe("Walk");
		await decide(maker, await waitingOn(maker, kitId), {}, 8);
		expect(await firstItem(other, kitId)).toBe("Walk far");
	});

	it("taken back is used up", async () => {
		const { maker } = await setUp();
		const { kitId, reviewId } = await submitted(maker);
		await reject(maker, reviewId);
		expect(await starting(maker, kitId)).toMatchObject({ canAppeal: true });
		await appeal(maker, kitId);

		await maker.t.mutation(api.kits.review.takeBack, { kitId });

		expect(await stateOf(maker)).toEqual(["rejected"]);
		const { review } = await shown(maker, kitId);
		expect(review).toMatchObject({ appealUsed: true, state: "rejected" });
		expect(review).not.toHaveProperty("canAppeal");
		const start = await starting(maker, kitId);
		expect(start).toMatchObject({ blocked: "rejected" });
		expect(start).not.toHaveProperty("canAppeal");
		expect(await appeal(maker, kitId)).toEqual({ code: "closed", ok: false });
	});

	it("of an update is off once they saved the kit back to what's listed", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		await edit(maker, kitId, "Walk far");
		await submit(maker, kitId);
		await reject(maker, await waitingOn(maker, kitId));
		await edit(maker, kitId, "Walk");

		expect(await shown(maker, kitId)).not.toHaveProperty("review");
		expect(await appeal(maker, kitId)).toEqual({ code: "closed", ok: false });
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

	it("is called off when it comes back before anyone looks", async () => {
		const { maker } = await setUp();
		await seedExercises(maker);
		const kitId = await listed(maker, WITH_EXERCISES);
		await turn(maker, "One", false);
		await sweep(maker);
		await turn(maker, "One", true);
		await sweep(maker);

		expect(await queue(maker)).toEqual([]);
		expect((await kitRow(maker, kitId))?.contentReviewId).toBeUndefined();
	});

	it("is fine as it is when a reviewer says so, until something else goes", async () => {
		const { maker } = await setUp();
		await seedExercises(maker);
		const kitId = await listed(maker, WITH_EXERCISES);
		await turn(maker, "One", false);
		await sweep(maker);
		const [row] = await queue(maker);
		const reviewId = row?.id as Id<"kit_reviews">;

		await decide(maker, reviewId);
		await sweep(maker);
		expect(await queue(maker)).toEqual([]);
		expect((await kitRow(maker, kitId))?.shelf).toBe("listed");
		expect(await kinds(maker)).toEqual(["approved"]);

		await turn(maker, "Two", false);
		await sweep(maker);
		expect(await queue(maker)).toHaveLength(1);
	});

	it("is its maker's to change when a reviewer asks, and an approved new version settles it", async () => {
		const { maker, other } = await setUp();
		await seedExercises(maker);
		const kitId = await listed(maker, WITH_EXERCISES);
		const installId = await add(other, kitId);
		await turn(maker, "One", false);
		await sweep(maker);
		const [row] = await queue(maker);

		await decide(maker, row?.id as Id<"kit_reviews">, {
			note: "Swap the breathing",
			outcome: "changes_asked",
		});

		expect(await stateOf(maker)).toEqual(["changes_asked"]);
		expect(await kinds(maker)).toEqual(["content_changes_asked", "approved"]);
		expect(await shown(maker, kitId)).toMatchObject({
			canEdit: true,
			review: {
				note: "Swap the breathing",
				reason: "content_gone",
				state: "content_changes_asked",
			},
		});

		const draft = await maker.t.query(api.kits.make.editing, {
			kitId,
			now: NOW,
		});
		await maker.t.mutation(api.kits.make.saveVersion, {
			...KIT,
			items: [
				...(draft?.items ?? [])
					.filter((item) => item.picked && item.name !== "One")
					.map(({ key: _, picked: __, ...item }) => item as never),
				plain("Make tea"),
			],
			kitId,
			versionId: draft?.versionId ?? "",
		});
		expect(await submit(maker, kitId)).toEqual({ ok: true });
		await decide(maker, await waitingOn(maker, kitId));

		expect(await stateOf(maker)).toEqual(["listed"]);
		expect((await kitRow(maker, kitId))?.contentReviewId).toBeUndefined();
		// Taking the update leaves what they had: the item stays, still marked.
		const update = await offered(other, installId);
		await other.t.mutation(api.kits.install.applyUpdate, {
			installId,
			version: update?.version ?? 0,
		});
		expect(await gone(other, kitId)).toEqual(["One"]);
	});

	it("asked about after an update was rejected doesn't hide the way to appeal that", async () => {
		const { maker } = await setUp();
		await seedExercises(maker);
		const kitId = await listed(maker, WITH_EXERCISES);
		await edit(maker, kitId, "Cure your nerves");
		await submit(maker, kitId);
		await reject(maker, await waitingOn(maker, kitId));
		await turn(maker, "One", false);
		await sweep(maker);
		const [row] = await queue(maker);
		vi.setSystemTime(NOW + 1000);
		await decide(maker, row?.id as Id<"kit_reviews">, {
			note: "Swap the breathing",
			outcome: "changes_asked",
		});

		expect((await shown(maker, kitId)).review).toMatchObject({
			canAppeal: true,
			state: "update_rejected",
		});
		await appeal(maker, kitId);
		vi.setSystemTime(NOW + 2000);
		await reject(maker, await waitingOn(maker, kitId), 8);
		expect((await shown(maker, kitId)).review).toMatchObject({
			state: "appeal_rejected",
		});
	});

	it("takes a kit with nothing left off the shelf until something is back; copies stay", async () => {
		const { maker, other } = await setUp();
		await seedExercises(maker);
		const all = ["One", "Two", "Three"];
		const kitId = await listed(maker, { items: all.map(breathing) });
		const friend = await asNewUser(3, maker.root);
		await add(friend, kitId);
		for (const title of all) {
			await turn(maker, title, false);
		}
		const shareId = "c".repeat(24);
		await maker.root.run((ctx) =>
			ctx.db.insert("kit_links", { createdAt: NOW, kitId, shareId })
		);
		const web = () =>
			maker.root.query(internal.kits.webPage.byShareId, { shareId });
		const share = () => other.t.query(internal.kits.share.target, { kitId });
		expect((await web()).kind).not.toBe("closed");
		expect(await share()).toMatchObject({ kind: "open", shareId });

		await sweep(maker);
		expect((await pageOf(other, { kitId })).kind).toBe("closed");
		expect(await gone(friend, kitId)).toEqual(all);
		expect(await stateOf(maker)).toEqual(["content_gone"]);
		expect(await shown(maker, kitId)).toMatchObject({
			canEdit: true,
			canShare: false,
			nothingLeft: true,
		});
		expect(await share()).toEqual({ kind: "closed" });
		expect(await web()).toEqual({ kind: "closed" });
		expect(await queue(maker)).toHaveLength(1);

		await turn(maker, "One", true);
		await sweep(maker);
		expect((await pageOf(other, { kitId })).kind).toBe("shelf");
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

	it("asks nothing of someone adding an item back to a copy that was reviewed", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		const installId = await add(other, kitId);
		await stop(maker, kitId);

		expect(await restoreFirst(other, kitId, installId)).toMatchObject({
			ok: true,
		});
		expect(await shown(other, kitId)).toMatchObject({
			kind: "shelf",
			kit: { items: [{ name: "Walk" }, {}, {}] },
		});
		expect((await mine(other))?.kit).not.toHaveProperty("linkOnly");
	});

	it("is left there by a stop sharing that was asked about its link alone", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		// The kit was approved while "Stop sharing" was still open.
		expect(await maker.t.mutation(api.kits.share.stop, { kitId })).toEqual({
			code: "closed",
			ok: false,
		});
		expect(await stateOf(maker)).toEqual(["listed"]);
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

	it("can send the very version that was on the shelf again", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		await stop(maker, kitId);
		expect(await submit(maker, kitId)).toEqual({ ok: true });
	});

	it("says nothing any more of an update that was turned down", async () => {
		const { maker } = await setUp();
		const kitId = await listed(maker);
		await edit(maker, kitId, "Cure your nerves");
		await submit(maker, kitId);
		await reject(maker, await waitingOn(maker, kitId));
		await stop(maker, kitId);
		expect(await stateOf(maker)).toEqual(["withdrawn"]);
		expect((await shown(maker, kitId)).review).toBeUndefined();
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
	const offShelf = (u: SeededUser, kitId: Id<"kits">) =>
		u.root.run((ctx) => ctx.db.patch("kits", kitId, { shelf: "none" }));
	/** The same, by the way there is: a delisting. */
	const delist = (u: SeededUser, kitId: Id<"kits">) =>
		admin(u).mutation(api.admin.kitReports.delist, {
			kitId,
			note: "Take the claim out",
			reason: "health_claim",
		});

	it("isn't shared by one that only ever opened the shelf's version", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		await other.t.action(api.kits.share.link, { kitId });
		await offShelf(maker, kitId);

		const page = await shown(maker, kitId);
		expect(page.sharing).toBeUndefined();
		expect(page.unsent).toBeUndefined();
		expect(await stateOf(maker)).not.toEqual(["link_only"]);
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

	it("gives an item back in the version the copy has, not the older one the link was sent with", async () => {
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
		expect(await firstItem(other, kitId)).toBe("Walk far");
		await offShelf(maker, kitId);

		expect(await firstItemAgain(other, kitId, installId)).toBe("Walk far");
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

it("keeps one waiting kit per maker, updates and appeals included", async () => {
	const { maker, other } = await setUp();
	await declareAge(other);
	const kitId = await listed(maker);
	await submit(maker, await made(maker, { name: "Sunday dread" }));
	await edit(maker, kitId, "Walk far");
	expect(await submit(maker, kitId)).toEqual({
		code: "one_waiting",
		ok: false,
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
