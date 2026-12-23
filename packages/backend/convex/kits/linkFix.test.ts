// @vitest-environment edge-runtime
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { PieceWordsCheck } from "../ai/pieces/check";
import { expectCode } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import {
	addByLink,
	admin,
	decide,
	declareAge,
	edit,
	KIT,
	made,
	NOW,
	ownPiece,
	pageOf,
	plain,
	setUp,
	submit,
} from "./review.helpers";

/**
 * Fixing a delisted kit whose maker can't put it on the shelf (#1247): a review
 * that opens its link again and nothing more.
 */

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
const captured = vi.hoisted(() => [] as { event: string }[]);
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

/** What the wording read flags, by part number, and Xolace's words for them. */
const model = vi.hoisted(() => ({
	asked: [] as string[],
	flagged: [] as number[] | "down",
	parts: [] as object[],
}));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: (args: { messages: { content: string }[]; system: string }) => {
				if (model.flagged === "down") {
					return Promise.reject(new Error("model down"));
				}
				const rewriting = args.system.includes("write new words");
				if (rewriting) {
					model.asked.push(args.messages[0]?.content ?? "");
				}
				const reply = rewriting
					? { parts: model.parts }
					: { flagged: model.flagged };
				return Promise.resolve({
					content: [{ text: JSON.stringify(reply), type: "text" }],
					id: crypto.randomUUID(),
					usage: { input_tokens: 500, output_tokens: 20 },
				});
			},
		},
	}),
}));

/** The safety check: `says` for words that hold `about`, a pass for the rest. */
const care = vi.hoisted(() => ({
	about: "",
	asked: [] as string[],
	says: { kind: "pass" } as PieceWordsCheck,
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: (parts: string[]) => {
		const words = parts.join("\n");
		care.asked.push(words);
		return Promise.resolve(
			words.includes(care.about) ? care.says : { kind: "pass" }
		);
	},
}));

beforeEach(() => {
	model.asked.length = 0;
	model.flagged = [];
	model.parts = [];
	care.about = "";
	care.asked.length = 0;
	care.says = { kind: "pass" };
	captured.length = 0;
	store.clear();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

const HOUR = 3_600_000;
const SHARE_ID = "a".repeat(24);
const WHY = { note: "Take the claim out", reason: "health_claim" } as const;

type SendArgs = Omit<FunctionArgs<typeof api.kits.linkFix.send>, "kitId">;
const send = (u: SeededUser, kitId: Id<"kits">, said: SendArgs = {}) =>
	u.t.action(api.kits.linkFix.send, { firstName: "Efua", kitId, ...said });

const delist = (u: SeededUser, kitId: Id<"kits">) =>
	admin(u).mutation(api.admin.kitReports.delist, { ...WHY, kitId });

const kitRow = (u: SeededUser, kitId: Id<"kits">) =>
	u.root.run((ctx) => ctx.db.get("kits", kitId));

async function waiting(u: SeededUser, kitId: Id<"kits">) {
	const id = (await kitRow(u, kitId))?.pendingReviewId;
	if (!id) {
		throw new Error("nothing waits");
	}
	return id;
}

const theirs = async (u: SeededUser, kitId: Id<"kits">) => {
	const page = await pageOf(u, { kitId });
	if (page.kind === "closed") {
		throw new Error("closed");
	}
	return page;
};

const versionsOf = (u: SeededUser, kitId: Id<"kits">) =>
	u.root.run((ctx) =>
		ctx.db
			.query("kit_versions")
			.withIndex("by_kit_and_number", (q) => q.eq("kitId", kitId))
			.collect()
	);

const addByLinkId = (u: SeededUser, shareId: string) =>
	u.t.mutation(api.kits.install.add, {
		acknowledgedUnreviewed: true,
		shareId,
	} as never);

const latestNotice = async (u: SeededUser) =>
	(await u.t.query(api.kits.notices.list, {}))[0]?.kind;

const firstByLink = async (u: SeededUser) => {
	const page = await pageOf(u, { shareId: SHARE_ID });
	return page.kind === "closed" ? "closed" : page.kit.items[0]?.name;
};

/** A teen's kit, shared by link and delisted an hour later. `third` has never seen it. */
async function teensDelisted(more: Partial<typeof KIT> = {}) {
	const { maker: adult, other: teen } = await setUp();
	await declareAge(teen, "2010-01-01");
	const third = await asNewUser(3, adult.root);
	const kitId = await made(teen, more);
	await addByLink(teen, adult, kitId);
	vi.setSystemTime(NOW + HOUR);
	await delist(teen, kitId);
	vi.setSystemTime(NOW + 2 * HOUR);
	return { holder: adult, kitId, teen, third };
}

const pause = (u: SeededUser) =>
	u.root.run((ctx) =>
		ctx.db.insert("kit_maker_standing", {
			emotionalProfileId: u.profileId,
			pausedAt: NOW,
		})
	);

const unpause = (u: SeededUser) =>
	u.root.run(async (ctx) => {
		for (const { _id } of await ctx.db.query("kit_maker_standing").collect()) {
			await ctx.db.delete("kit_maker_standing", _id);
		}
	});

describe("a teen's delisted kit", () => {
	it("opens its link again once the fix is approved, and stays off the shelf", async () => {
		const { holder, kitId, teen, third } = await teensDelisted();
		expect(await theirs(teen, kitId)).toMatchObject({
			delisted: { linkFix: true, linkOnly: true },
		});
		// As it was, there's nothing to send.
		expect((await theirs(teen, kitId)).canSubmit).toBeUndefined();
		expect(await send(teen, kitId)).toMatchObject({ code: "closed" });

		await edit(teen, kitId, "Walk far");
		expect((await theirs(teen, kitId)).canSubmit).toBe(true);
		expect(await submit(teen, kitId)).toMatchObject({ code: "age_restricted" });
		captured.length = 0;
		expect(await send(teen, kitId)).toEqual({ ok: true });
		expect(captured.map(({ event }) => event)).not.toContain("kit_submitted");
		expect(await firstByLink(third)).toBe("closed");
		expect(await theirs(teen, kitId)).toMatchObject({
			review: { state: "waiting" },
		});

		const reviewId = await waiting(teen, kitId);
		const opened = await admin(teen).query(api.admin.kits.openReview, {
			reviewId,
		});
		expect(opened).toMatchObject({
			diff: { items: [{ change: "changed", was: { name: "Walk" } }] },
			review: { kind: "link_fix" },
		});
		await decide(teen, reviewId);

		expect(await firstByLink(third)).toBe("Walk far");
		// Shared by link as before: unchecked to others, and on no shelf.
		expect(await pageOf(third, { shareId: SHARE_ID })).toMatchObject({
			kind: "link_only",
			kit: { maker: { credit: { firstName: "Efua" } } },
		});
		expect(
			await third.t.query(api.kits.shelf.forNeed, { need: "exams" })
		).toEqual([]);
		const page = await theirs(teen, kitId);
		expect(page).toMatchObject({ canEdit: true, sharing: true });
		expect(page.unsent).toBeUndefined();
		expect(page.delisted).toBeUndefined();
		expect(await latestNotice(teen)).toBe("relisted");
		expect((await kitRow(teen, kitId))?.listedAt).toBeUndefined();
		// Whoever has it is offered the fix.
		await holder.t.mutation(api.kits.install.applyUpdate, {
			acknowledgedUnreviewed: true,
			installId: await holder.root.run(
				async (ctx) =>
					(await ctx.db.query("kit_installs").collect()).find(
						(copy) => copy.emotionalProfileId === holder.profileId
					)?._id as Id<"kit_installs">
			),
			version: 2,
		});
		expect((await theirs(holder, kitId)).kit.items[0]?.name).toBe("Walk far");
	});

	it("asks what a link asks before it's sent: a name, the wording, and a new piece", async () => {
		const { kitId, teen } = await teensDelisted();
		const pieceId = await ownPiece(teen);
		const editing = await teen.t.query(api.kits.make.editing, {
			kitId,
			now: NOW,
		});
		await teen.t.mutation(api.kits.make.saveVersion, {
			...KIT,
			items: [
				plain("My calm one", { contentKey: pieceId, kind: "piece" } as never),
				plain("Call Kofi"),
				plain("Make tea"),
			],
			kitId,
			versionId: editing?.versionId ?? "",
		});
		expect(editing).toMatchObject({ delisted: true, onShelf: true });
		model.flagged = [2];
		expect(await send(teen, kitId, { firstName: undefined })).toEqual({
			ask: { firstName: true, flagged: 1, piece: true },
			code: "ask",
			ok: false,
		});
		expect(await send(teen, kitId, { firstName: "Efua Mensah" })).toEqual({
			code: "invalid_name",
			ok: false,
		});
		expect(await send(teen, kitId, { acknowledged: true })).toMatchObject({
			ask: { firstName: false, piece: true },
		});
		expect(
			await send(teen, kitId, { acknowledged: true, agreedPiece: true })
		).toEqual({ ok: true });
		await decide(teen, await waiting(teen, kitId));
		expect((await kitRow(teen, kitId))?.agreedPieces).toEqual([pieceId]);
	});

	it("isn't sent with words that can't go out", async () => {
		const { kitId, teen } = await teensDelisted();
		await edit(teen, kitId, "Give up on it");
		care.about = "Give up";
		for (const kind of ["content", "crisis"] as const) {
			care.says = { kind };
			expect(await send(teen, kitId)).toEqual({ code: kind, ok: false });
		}
		expect((await kitRow(teen, kitId))?.pendingReviewId).toBeUndefined();
	});

	it("goes again once they've changed what was asked", async () => {
		const { kitId, teen, third } = await teensDelisted();
		await edit(teen, kitId, "Walk far");
		await send(teen, kitId);
		await decide(teen, await waiting(teen, kitId), {
			...WHY,
			outcome: "changes_asked",
		});
		expect(await latestNotice(teen)).toBe("changes_asked");
		expect(await send(teen, kitId)).toMatchObject({ code: "closed" });

		await edit(teen, kitId, "Walk home");
		expect(await send(teen, kitId)).toEqual({ ok: true });
		await decide(teen, await waiting(teen, kitId));
		expect(await firstByLink(third)).toBe("Walk home");
	});

	it("stays closed once the fix is rejected, but for one appeal", async () => {
		const { kitId, teen, third } = await teensDelisted();
		await edit(teen, kitId, "Walk far");
		await send(teen, kitId);
		const no = { ...WHY, outcome: "rejected" } as const;
		await decide(teen, await waiting(teen, kitId), no);
		expect(await latestNotice(teen)).toBe("link_rejected");
		expect(await theirs(teen, kitId)).toMatchObject({
			review: { canAppeal: true, state: "link_rejected" },
		});

		vi.setSystemTime(NOW + 3 * HOUR);
		await edit(teen, kitId, "Walk home");
		expect((await theirs(teen, kitId)).canSubmit).toBeUndefined();
		expect(await send(teen, kitId)).toMatchObject({ code: "closed" });
		expect(
			await teen.t.action(api.kits.review.appeal, { kitId, note: "Look again" })
		).toEqual({ ok: true });
		// Whoever turned it down doesn't decide on it again.
		const appealed = await waiting(teen, kitId);
		await expectCode(() => decide(teen, appealed), "first_reviewer");
		expect(await firstByLink(third)).toBe("closed");
		// The version that was turned down, with the later one still theirs to send.
		await decide(teen, appealed, {}, 8);
		expect(await firstByLink(third)).toBe("Walk far");
		expect(await theirs(teen, kitId)).toMatchObject({
			sharing: true,
			unsent: true,
		});

		// Whoever took that version is offered the later one, once it's sent.
		await addByLinkId(third, SHARE_ID);
		await teen.t.action(api.kits.share.link, { firstName: "Efua", kitId });
		expect(await firstByLink(third)).toBe("Walk home");
		expect((await third.t.query(api.kits.mine.list, {}))?.installed).toEqual([
			expect.objectContaining({ update: true }),
		]);
		const last = (await versionsOf(teen, kitId)).at(-1);
		expect(last?.sentAt).toBeDefined();
		expect(last?.delistedAt).toBeUndefined();
	});

	it("needs no review once the team relists it", async () => {
		const { kitId, teen, third } = await teensDelisted();
		await edit(teen, kitId, "Walk far");
		await send(teen, kitId);
		await admin(teen).mutation(api.admin.kitReports.relist, { kitId });

		expect((await kitRow(teen, kitId))?.pendingReviewId).toBeUndefined();
		expect(await admin(teen).query(api.admin.kits.listQueue, {})).toEqual([]);
		expect(await firstByLink(third)).toBe("Walk");
		expect(await theirs(teen, kitId)).toMatchObject({ unsent: true });
		expect(
			await teen.t.action(api.kits.share.link, {
				firstName: "Efua",
				kitId,
			})
		).toMatchObject({ ok: true });
		expect(await firstByLink(third)).toBe("Walk far");
	});
});

describe("an adult's delisted kit", () => {
	async function adultsDelisted(
		before?: (u: SeededUser, id: Id<"kits">) => Promise<unknown>
	) {
		const { maker, other } = await setUp();
		const kitId = await made(maker);
		await before?.(maker, kitId);
		await addByLink(maker, other, kitId);
		vi.setSystemTime(NOW + HOUR);
		await delist(maker, kitId);
		vi.setSystemTime(NOW + 2 * HOUR);
		await edit(maker, kitId, "Walk far");
		return { kitId, maker, other };
	}

	it("goes for the shelf as before, not for its link alone", async () => {
		const { kitId, maker } = await adultsDelisted();
		const page = await theirs(maker, kitId);
		expect(page.canSubmit).toBe(true);
		expect(page.delisted?.linkFix).toBeUndefined();
		expect(await send(maker, kitId)).toMatchObject({ code: "closed" });
		expect(await submit(maker, kitId)).toEqual({ ok: true });
	});

	it("goes for its link while their submissions are paused, one at a time", async () => {
		const { kitId, maker, other } = await adultsDelisted();
		await pause(maker);
		expect(await send(maker, kitId)).toEqual({ ok: true });
		expect(await send(maker, kitId)).toMatchObject({ code: "closed" });
		await decide(maker, await waiting(maker, kitId));
		expect(await firstByLink(other)).toBe("Walk far");
	});

	it("can go on the shelf as it is once they may again, its link closed or not", async () => {
		const { kitId, maker } = await adultsDelisted();
		await pause(maker);
		await send(maker, kitId);
		await decide(maker, await waiting(maker, kitId));
		await maker.t.mutation(api.kits.share.stop, { kitId });
		await unpause(maker);

		expect(await submit(maker, kitId)).toEqual({ ok: true });
	});

	it("goes for its link when the shelf turned it down, which stays so", async () => {
		const { kitId, maker, other } = await adultsDelisted(async (u, id) => {
			await submit(u, id);
			await decide(u, await waiting(u, id), { ...WHY, outcome: "rejected" });
		});
		expect(await theirs(maker, kitId)).toMatchObject({
			canSubmit: true,
			delisted: { linkFix: true },
		});
		expect(await submit(maker, kitId)).toMatchObject({ code: "rejected" });
		expect(await send(maker, kitId)).toEqual({ ok: true });
		await decide(maker, await waiting(maker, kitId));

		expect(await firstByLink(other)).toBe("Walk far");
		await edit(maker, kitId, "Walk home");
		expect(await submit(maker, kitId)).toMatchObject({ code: "rejected" });
	});

	it("keeps the appeal of an earlier rejection for the shelf", async () => {
		const { kitId, maker } = await adultsDelisted(async (u, id) => {
			await submit(u, id);
			await decide(u, await waiting(u, id), { ...WHY, outcome: "rejected" });
		});
		await send(maker, kitId);
		await decide(maker, await waiting(maker, kitId));

		expect(await theirs(maker, kitId)).toMatchObject({
			review: { canAppeal: true, state: "rejected" },
		});
		expect(
			await maker.t.action(api.kits.review.appeal, { kitId, note: "Again" })
		).toEqual({ ok: true });
	});

	it("may go for the shelf as it is, once the team relisted it over a rejected link fix", async () => {
		const { kitId, maker } = await adultsDelisted();
		await pause(maker);
		await send(maker, kitId);
		await decide(maker, await waiting(maker, kitId), {
			...WHY,
			outcome: "rejected",
		});
		await admin(maker).mutation(api.admin.kitReports.relist, { kitId });
		await unpause(maker);

		const page = await theirs(maker, kitId);
		expect(page.canSubmit).toBe(true);
		expect(page.review).toBeUndefined();
		expect(await submit(maker, kitId)).toEqual({ ok: true });
	});

	it("can't have an earlier delisting's rejection looked at again", async () => {
		const { kitId, maker } = await adultsDelisted();
		await pause(maker);
		await send(maker, kitId);
		await decide(maker, await waiting(maker, kitId), {
			...WHY,
			outcome: "rejected",
		});
		await admin(maker).mutation(api.admin.kitReports.relist, { kitId });
		vi.setSystemTime(NOW + 3 * HOUR);
		await delist(maker, kitId);

		expect(
			await maker.t.action(api.kits.review.appeal, { kitId, note: "Again" })
		).toMatchObject({ ok: false });
	});

	it("gets no second way back once its shelf fix was rejected", async () => {
		const { kitId, maker } = await adultsDelisted();
		await submit(maker, kitId);
		await decide(maker, await waiting(maker, kitId), {
			...WHY,
			outcome: "rejected",
		});
		vi.setSystemTime(NOW + 3 * HOUR);
		await edit(maker, kitId, "Walk home");

		expect((await theirs(maker, kitId)).canSubmit).toBeUndefined();
		expect(await send(maker, kitId)).toMatchObject({ code: "closed" });
	});

	it("gets no way onto the shelf once its link fix was rejected, pause or not", async () => {
		const { kitId, maker } = await adultsDelisted();
		await pause(maker);
		await send(maker, kitId);
		await decide(maker, await waiting(maker, kitId), {
			...WHY,
			outcome: "rejected",
		});
		await unpause(maker);
		await edit(maker, kitId, "Walk home");

		expect(await submit(maker, kitId)).toMatchObject({ code: "rejected" });
		expect((await theirs(maker, kitId)).canSubmit).toBeUndefined();
	});
});

it("a rejected link fix is final for a kit that was once on the shelf too", async () => {
	const { maker } = await setUp();
	const kitId = await made(maker);
	await submit(maker, kitId);
	await decide(maker, await waiting(maker, kitId));
	await maker.t.mutation(api.kits.share.stop, { kitId, offShelf: true });
	expect(
		await maker.t.action(api.kits.share.link, { firstName: "Efua", kitId })
	).toMatchObject({ ok: true });
	vi.setSystemTime(NOW + HOUR);
	await delist(maker, kitId);
	await pause(maker);
	vi.setSystemTime(NOW + 2 * HOUR);
	await edit(maker, kitId, "Walk far");
	expect(await send(maker, kitId)).toEqual({ ok: true });
	await decide(maker, await waiting(maker, kitId), {
		...WHY,
		outcome: "rejected",
	});
	await edit(maker, kitId, "Walk home");

	expect((await theirs(maker, kitId)).canSubmit).toBeUndefined();
	expect(await send(maker, kitId)).toMatchObject({ code: "closed" });
	// The shelf is open to it again once they may use it, as it was before.
	await unpause(maker);
	expect(await submit(maker, kitId)).toEqual({ ok: true });
});

it("a kit taken off the shelf is fixed for the shelf, paused or not", async () => {
	const { maker } = await setUp();
	const kitId = await made(maker);
	await submit(maker, kitId);
	await decide(maker, await waiting(maker, kitId));
	await delist(maker, kitId);
	await edit(maker, kitId, "Walk far");
	await pause(maker);

	expect((await theirs(maker, kitId)).delisted?.linkFix).toBeUndefined();
	expect(await send(maker, kitId)).toMatchObject({ code: "closed" });
});
