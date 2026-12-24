// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { becomeXolacer } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import { asFirstShape } from "./offers.helpers";
import {
	add,
	admin,
	decide,
	declareAge,
	edit,
	KIT,
	listed,
	made,
	NOW,
	pageOf,
	remixed,
	setUp,
	submit,
} from "./review.helpers";

/** Blocking the person who made a kit (#1253), from both sides of it. */

const h = vi.hoisted(() => ({ captured: [] as unknown[] }));
const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
vi.mock("../posthog", () => ({
	posthog: {
		capture: (_: unknown, event: unknown) => {
			h.captured.push(event);
			return Promise.resolve();
		},
	},
}));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragFake(store));
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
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
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	profilePushDevices: async () => [],
	pushNotifications: { removeToken: async () => null },
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: () => Promise.resolve({ kind: "pass" }),
}));

beforeEach(() => {
	h.captured.length = 0;
	store.clear();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

interface At {
	kitId?: string;
	shareId?: string;
}
const block = (u: SeededUser, at: At) =>
	u.t.mutation(api.kits.blocks.block, at);
const unblock = (u: SeededUser, at: At) =>
	u.t.mutation(api.kits.blocks.unblock, at);
const undo = (u: SeededUser, undoId: string) =>
	u.t.mutation(api.kits.blocks.undo, { undoId });
/** Blocks a kit's maker, and gives what its Undo sends. */
async function blockToUndo(u: SeededUser, at: At): Promise<string> {
	const result = await block(u, at);
	if (!(result.ok && result.undoId)) {
		throw new Error("nothing to undo");
	}
	return result.undoId;
}
/** That it was done, whatever it gave to undo it. */
const blockedNow = { ok: true, undoId: expect.any(String) };

const settle = (u: SeededUser) =>
	u.root.finishAllScheduledFunctions(vi.runAllTimers);

const notBlockable = { code: "not_blockable", ok: false };

/** A kit the team entered, with a partner or without, on the shelf. */
async function entered(
	u: SeededUser,
	partner?: {
		approvedOn: string;
		keptAt: string;
		name: string;
		timezone: string;
	}
): Promise<Id<"kits">> {
	const { kitId, reviewId } = await admin(u, 7).mutation(
		api.admin.kitEntry.enter,
		{ ...KIT, needs: ["exams"], ...(partner ? { partner } : {}) }
	);
	await decide(u, reviewId);
	return kitId;
}

describe("who can be blocked", () => {
	it("isn't the team, a partner or a Xolacer", async () => {
		const { maker, other } = await setUp();
		await becomeXolacer(maker);
		const kits = [
			await listed(maker),
			await entered(maker),
			await entered(maker, {
				approvedOn: "2026-12-18",
				keptAt: "Partners folder",
				name: "Campus Care",
				timezone: "Africa/Accra",
			}),
		];

		for (const kitId of kits) {
			expect(await block(other, { kitId })).toEqual(notBlockable);
			expect(await unblock(other, { kitId })).toEqual(notBlockable);
		}
	});
});

/** What its maker saved last, sent for the shelf and approved. */
async function approved(maker: SeededUser, kitId: Id<"kits">) {
	await submit(maker, kitId);
	const kit = await maker.root.run((ctx) => ctx.db.get("kits", kitId));
	if (!kit?.pendingReviewId) {
		throw new Error("not sent");
	}
	await decide(maker, kit.pendingReviewId);
}

/** The maker, the person who blocks them, and another maker with a kit of their own. */
async function threePeople() {
	const { maker, other: blocker } = await setUp();
	const bystander = await asNewUser(3, maker.root);
	await declareAge(bystander);
	const kitId = await listed(maker);
	const theirs = await listed(bystander, { name: "Slow mornings" });
	return { blocker, bystander, kitId, maker, theirs };
}

/** Every kit someone sees on the shelf and in Explore's section, by where. */
async function shelfOf(u: SeededUser) {
	const ids = (kits: { id: Id<"kits"> }[] = []) => kits.map(({ id }) => id);
	const browse = await u.t.query(api.kits.shelf.browse, {});
	const section = await u.t.query(api.kits.shelf.section, { now: NOW });
	const need = await u.t.query(api.kits.shelf.forNeed, { need: "exams" });
	return {
		need: ids(need ?? []),
		newest: ids(browse?.newest),
		season: ids(browse?.season?.kits),
		section: ids(section?.kits),
		students: ids(browse?.fromStudents),
	};
}

describe("on the shelf", () => {
	it("a blocked maker's kits go for the one who blocked them alone, until they're unblocked", async () => {
		const { blocker, bystander, kitId, maker, theirs } = await threePeople();
		await maker.root.run((ctx) =>
			ctx.db.insert("kit_shelf_config", {
				line: "For the week before",
				seasonPick: [kitId, theirs],
				title: "Exam season",
				updatedAt: NOW,
				updatedBy: "test",
			})
		);
		const everything = await shelfOf(blocker);
		expect(everything.season).toEqual([kitId, theirs]);
		expect(everything.students).toHaveLength(2);

		expect(await block(blocker, { kitId })).toEqual(blockedNow);
		// Done already, so there's nothing for an Undo to take back.
		expect(await block(blocker, { kitId })).toEqual({ ok: true });

		const only = [theirs];
		expect(await shelfOf(blocker)).toEqual({
			need: only,
			newest: only,
			season: only,
			section: only,
			students: only,
		});
		expect(await shelfOf(bystander)).toEqual(everything);
		expect(await shelfOf(maker)).toEqual(everything);

		expect(await unblock(blocker, { kitId })).toEqual({ ok: true });
		expect(await shelfOf(blocker)).toEqual(everything);
	});
});

describe("Undo", () => {
	it("leaves no block when it took back the only one, and does nothing sent again", async () => {
		const { blocker, kitId } = await threePeople();
		const everything = await shelfOf(blocker);
		const undoId = await blockToUndo(blocker, { kitId });

		expect(await undo(blocker, undoId)).toEqual({ ok: true });

		expect(await shelfOf(blocker)).toEqual(everything);
		expect(
			await blocker.root.run((ctx) =>
				ctx.db.query("kit_maker_blocks").collect()
			)
		).toEqual([]);

		await block(blocker, { kitId });
		await undo(blocker, undoId);
		expect(await kindOf(blocker, { kitId })).toBe("closed");
	});

	it("is only theirs: no one else can undo or lift their block", async () => {
		const { blocker, bystander, kitId, maker } = await threePeople();
		const undoId = await blockToUndo(blocker, { kitId });
		await block(bystander, { kitId });

		for (const u of [bystander, maker]) {
			await undo(u, undoId);
			await unblock(u, { kitId });
		}

		expect(await kindOf(bystander, { kitId })).toBe("shelf");
		expect(await kindOf(blocker, { kitId })).toBe("closed");
	});
});

const SHARE_ID = "a".repeat(24);

/** The kit's link, as its maker sends the version they saved last. */
const linkTo = (u: SeededUser, kitId: Id<"kits">, shareId = SHARE_ID) =>
	u.root.run(async (ctx) => {
		const open = await ctx.db
			.query("kit_links")
			.withIndex("by_shareId", (q) => q.eq("shareId", shareId))
			.unique();
		const kit = await ctx.db.get("kits", kitId);
		const sentVersionId = kit?.pendingVersionId ?? kit?.liveVersionId;
		if (open) {
			await ctx.db.patch("kit_links", open._id, { sentVersionId });
			return;
		}
		await ctx.db.insert("kit_links", {
			createdAt: NOW,
			kitId,
			sentVersionId,
			shareId,
		});
		await ctx.db.patch("kits", kitId, { linkedAt: NOW });
	});

/** A kit of `maker`'s that's only shared by link, under their first name. */
async function linkOnly(maker: SeededUser, shareId = SHARE_ID) {
	const kitId = await made(maker);
	await linkTo(maker, kitId, shareId);
	await maker.root.run((ctx) =>
		ctx.db.patch("kits", kitId, {
			credit: { firstName: "Efua", kind: "person" },
		})
	);
	return kitId;
}

/** What a page says of blocking its maker; null while it's closed. */
const saysOf = async (u: SeededUser, at: At) => {
	const page = await pageOf(u, at);
	return page.kind === "closed" ? null : (page.makerBlock ?? "nothing");
};
const kindOf = async (u: SeededUser, at: At) => (await pageOf(u, at)).kind;
const addTo = (u: SeededUser, at: At) =>
	u.t.mutation(api.kits.install.add, { ...at, acknowledgedUnreviewed: true });

const closed = { kind: "closed" };
const refusedAsBlocked = { code: "blocked", ok: false };

describe("a blocked maker's kit", () => {
	it("reads as gone and can't be added, from the shelf or by its link", async () => {
		const { blocker, bystander, kitId, theirs } = await threePeople();
		await linkTo(blocker, kitId);
		expect(await kindOf(blocker, { kitId })).toBe("shelf");
		await block(blocker, { kitId });

		for (const at of [{ kitId }, { shareId: SHARE_ID }]) {
			expect(await pageOf(blocker, at)).toEqual(closed);
			expect(await addTo(blocker, at)).toEqual(refusedAsBlocked);
			expect(await kindOf(bystander, at)).toBe("shelf");
			expect(await addTo(bystander, at)).toMatchObject({ ok: true });
		}
		expect(await kindOf(blocker, { kitId: theirs })).toBe("shelf");
	});

	it("can be blocked and unblocked from its link alone", async () => {
		const { maker, other } = await setUp();
		const kitId = await linkOnly(maker);
		const at = { shareId: SHARE_ID };
		expect(await block(other, { kitId })).toEqual({
			code: "closed",
			ok: false,
		});

		expect(await block(other, at)).toEqual(blockedNow);
		expect(await pageOf(other, at)).toEqual(closed);
		expect(await addTo(other, at)).toEqual(refusedAsBlocked);

		await unblock(other, at);
		expect(await kindOf(other, at)).toBe("link_only");
	});
});

const installsOf = async (u: SeededUser) =>
	(await u.t.query(api.kits.mine.list, {}))?.installed ?? [];
/** The words of a page's items, or null while it's closed. */
const itemsOn = async (u: SeededUser, at: At) => {
	const page = await pageOf(u, at);
	return page.kind === "closed" ? null : page.kit.items.map(({ name }) => name);
};
const WORDS = ["Walk", "Call a friend", "Make tea"];

describe("a kit they have from a blocked maker", () => {
	/** A copy added by link, with a newer version its maker has sent since. */
	async function behind() {
		const { maker, other } = await setUp();
		const third = await asNewUser(3, maker.root);
		const kitId = await linkOnly(maker);
		const at = { shareId: SHARE_ID };
		const added = await addTo(other, at);
		await addTo(third, at);
		if (!added.ok) {
			throw new Error(added.code);
		}
		await edit(maker, kitId, "Walk further");
		await linkTo(maker, kitId);
		return { at, installId: added.installId, kitId, other, third };
	}

	it("stays as they have it, with no update offered until they're unblocked", async () => {
		const { at, installId, kitId, other, third } = await behind();
		const update = { acknowledgedUnreviewed: true, installId, version: 2 };
		expect(await installsOf(other)).toMatchObject([{ update: true }]);
		expect(await itemsOn(other, at)).toContain("Walk further");

		await block(other, { kitId });

		expect(await installsOf(other)).toMatchObject([{ installId }]);
		expect(await installsOf(other)).not.toMatchObject([{ update: true }]);
		expect(
			await other.t.query(api.kits.install.updateSummary, { installId })
		).toBeNull();
		expect(
			await other.t.mutation(api.kits.install.applyUpdate, update)
		).toEqual({ code: "closed", ok: false });
		expect(await itemsOn(other, { kitId })).toEqual(WORDS);
		expect(await itemsOn(other, at)).toEqual(WORDS);
		expect(await addTo(other, at)).toMatchObject({ existing: true, installId });
		expect(await installsOf(third)).toMatchObject([{ update: true }]);

		await unblock(other, { kitId });
		expect(await installsOf(other)).toMatchObject([{ update: true }]);
	});

	it("gives an item back in the words they had, never the maker's newer ones", async () => {
		const { installId, kitId, other } = await behind();
		await block(other, { kitId });
		const copy = await other.root.run((ctx) =>
			ctx.db.get("kit_installs", installId)
		);
		const item = { installId, itemKey: copy?.items[0]?.itemKey ?? "" };
		await other.t.mutation(api.kits.install.removeItem, item);
		expect(await itemsOn(other, { kitId })).toEqual(WORDS);

		expect(
			await other.t.mutation(api.kits.install.restoreItem, {
				...item,
				acknowledgedUnreviewed: true,
			})
		).toEqual({ ok: true });
		expect(await itemsOn(other, { kitId })).toEqual(WORDS);
	});

	it("says it can be blocked, then that it is, and never says so of one that names nobody", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		const withdrawn = await listed(maker, { name: "Old one" });
		await add(other, kitId);
		await add(other, withdrawn);
		await maker.t.mutation(api.kits.share.stop, {
			kitId: withdrawn,
			offShelf: true,
		});
		const said = (u: SeededUser, id: Id<"kits">) => saysOf(u, { kitId: id });
		expect(await said(other, kitId)).toBe("can_block");
		expect(await said(maker, kitId)).toBe("nothing");
		expect(await said(other, withdrawn)).toBe("nothing");
		expect(await block(other, { kitId: withdrawn })).toEqual(notBlockable);

		await block(other, { kitId });
		expect(await said(other, kitId)).toBe("blocked");
		// Whose it was isn't told by the block either.
		expect(await said(other, withdrawn)).toBe("nothing");
	});
});

it("leaves the kits they made as a Xolacer, which would say whose the earlier one was", async () => {
	const { maker, other } = await setUp();
	const before = await listed(maker);
	await becomeXolacer(maker);
	const asXolacer = await listed(maker, { name: "River's kit" });

	expect(await block(other, { kitId: before })).toEqual(blockedNow);

	expect((await shelfOf(other)).need).toEqual([asXolacer]);
	expect(await kindOf(other, { kitId: before })).toBe("closed");
	expect(await kindOf(other, { kitId: asXolacer })).toBe("shelf");
	expect(await addTo(other, { kitId: asXolacer })).toMatchObject({ ok: true });
	await edit(maker, asXolacer, "Walk further");
	await approved(maker, asXolacer);
	expect(await installsOf(other)).toMatchObject([{ update: true }]);
});

describe("a maker whose standing or kit changes", () => {
	/** A Xolacer stepping away, or back. */
	const active = (u: SeededUser, on: boolean) =>
		u.root.run((ctx) => ctx.db.patch("users", u.userId, { isXolacer: on }));
	/** The kits on a Xolacer's profile, as someone who may open it sees them. */
	const profileOf = async (viewer: SeededUser, xolacer: SeededUser) => {
		vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
		const kits = await viewer.t.query(api.kits.xolacer.onShelf, {
			xolacerProfileId: xolacer.profileId,
		});
		return kits.map(({ id }) => id);
	};

	it("is blocked like anyone on a link that doesn't say they're a Xolacer", async () => {
		const { maker, other } = await setUp();
		await becomeXolacer(maker);
		const asXolacer = await listed(maker);
		await linkOnly(maker);
		const second = { shareId: "b".repeat(24) };
		await linkOnly(maker, second.shareId);
		const at = { shareId: SHARE_ID };
		expect(await saysOf(other, at)).toBe("can_block");

		expect(await block(other, at)).toEqual(blockedNow);

		expect(await kindOf(other, at)).toBe("closed");
		expect(await kindOf(other, second)).toBe("closed");
		expect((await shelfOf(other)).need).toEqual([asXolacer]);
		expect(await unblock(other, at)).toEqual({ ok: true });
		expect(await kindOf(other, second)).toBe("link_only");
	});

	it("can be blocked from a copy added by link, though the kit's on the shelf as a Xolacer's since", async () => {
		const { maker, other } = await setUp();
		await becomeXolacer(maker);
		const first = { shareId: "b".repeat(24) };
		await linkOnly(maker, first.shareId);
		const kitId = await linkOnly(maker);
		await addTo(other, { shareId: SHARE_ID });
		await block(other, first);
		await edit(maker, kitId, "Walk further");
		await approved(maker, kitId);
		expect((await shelfOf(other)).need).toEqual([kitId]);
		expect(await saysOf(other, { kitId })).toBe("can_block");

		expect(await block(other, { kitId })).toEqual(blockedNow);

		expect(await saysOf(other, { kitId })).toBe("blocked");
		expect((await shelfOf(other)).need).toEqual([]);
		expect(await kindOf(other, first)).toBe("closed");
	});

	/** Blocked from the first of two link kits, both on the shelf as a Xolacer's since. */
	async function blockedFromTheFirst() {
		const { maker, other } = await setUp();
		await becomeXolacer(maker);
		const firstLink = { shareId: "b".repeat(24) };
		const first = await linkOnly(maker, firstLink.shareId);
		const second = await linkOnly(maker);
		await addTo(other, { shareId: SHARE_ID });
		const undoFirst = await blockToUndo(other, firstLink);
		for (const kitId of [first, second]) {
			await edit(maker, kitId, "Walk further");
			await approved(maker, kitId);
		}
		return { first, maker, other, second, undoFirst };
	}

	it("stays blocked on every kit it was done from, once they're all on the shelf as a Xolacer's", async () => {
		const { first, other, second } = await blockedFromTheFirst();
		expect((await shelfOf(other)).need).toEqual([second]);

		expect(await block(other, { kitId: second })).toEqual(blockedNow);

		expect((await shelfOf(other)).need).toEqual([]);
		expect(await kindOf(other, { kitId: first })).toBe("closed");
		expect(await addTo(other, { kitId: first })).toEqual(refusedAsBlocked);
		expect(await saysOf(other, { kitId: second })).toBe("blocked");

		// It's one block on one person, undone from any of them.
		expect(await unblock(other, { kitId: first })).toEqual({ ok: true });
		expect((await shelfOf(other)).need.sort()).toEqual([first, second].sort());
	});

	it("is still blocked from the earlier kit after Undo, which brings back the later one alone", async () => {
		const { first, maker, other, second } = await blockedFromTheFirst();
		const before = await profileOf(other, maker);
		expect(before).toEqual([second]);
		const undoId = await blockToUndo(other, { kitId: second });
		expect(await profileOf(other, maker)).toEqual([]);
		expect(await installsOf(other)).not.toMatchObject([{ update: true }]);

		expect(await undo(other, undoId)).toEqual({ ok: true });

		expect((await shelfOf(other)).need).toEqual([second]);
		expect(await profileOf(other, maker)).toEqual(before);
		expect(await saysOf(other, { kitId: second })).toBe("can_block");
		expect(await installsOf(other)).toMatchObject([{ update: true }]);
		expect(await kindOf(other, { kitId: first })).toBe("closed");
		expect(await addTo(other, { kitId: first })).toEqual(refusedAsBlocked);
	});

	it("is still blocked from the later kit when the earlier block is the one undone", async () => {
		const { first, other, second, undoFirst } = await blockedFromTheFirst();
		await block(other, { kitId: second });

		await undo(other, undoFirst);

		expect((await shelfOf(other)).need).toEqual([first]);
		expect(await saysOf(other, { kitId: second })).toBe("blocked");
	});

	it("is still blocked by a row that holds only `kitIds`, until they're unblocked", async () => {
		const { first, maker, other, second } = await blockedFromTheFirst();
		await block(other, { kitId: second });
		await asFirstShape(other);

		expect((await shelfOf(other)).need).toEqual([]);
		expect(await profileOf(other, maker)).toEqual([]);
		expect(await kindOf(other, { kitId: first })).toBe("closed");
		expect(await addTo(other, { kitId: first })).toEqual(refusedAsBlocked);
		expect(await saysOf(other, { kitId: second })).toBe("blocked");
		expect(await installsOf(other)).not.toMatchObject([{ update: true }]);

		expect(await unblock(other, { kitId: first })).toEqual({ ok: true });
		expect((await shelfOf(other)).need.sort()).toEqual([first, second].sort());
		expect(await installsOf(other)).toMatchObject([{ update: true }]);
	});

	it("keeps the kit in `kitIds` through a block from another and its Undo", async () => {
		const { first, other, second } = await blockedFromTheFirst();
		await asFirstShape(other);
		const rows = () =>
			other.root.run((ctx) => ctx.db.query("kit_maker_blocks").collect());

		const undoId = await blockToUndo(other, { kitId: second });
		const [row] = await rows();
		expect(row?.from).toEqual([{ kitId: first }, { kitId: second, undoId }]);
		expect(row).not.toHaveProperty("kitIds");
		expect((await shelfOf(other)).need).toEqual([]);

		await undo(other, undoId);
		expect((await shelfOf(other)).need).toEqual([second]);
		expect(await kindOf(other, { kitId: first })).toBe("closed");

		// Only Unblock lifts the old one, which has nothing to undo it by.
		expect(await unblock(other, { kitId: first })).toEqual({ ok: true });
		expect(await rows()).toEqual([]);
	});

	it("stays blocked on the kit it was done from once they're a Xolacer again, and can be unblocked there", async () => {
		const { maker, other } = await setUp();
		await becomeXolacer(maker);
		const kitId = await listed(maker);
		await add(other, kitId);
		await active(maker, false);
		expect(await block(other, { kitId })).toEqual(blockedNow);

		await active(maker, true);
		const second = await listed(maker, { name: "River's other kit" });

		expect((await shelfOf(other)).need).toEqual([second]);
		expect(await profileOf(other, maker)).toEqual([second]);
		expect(await saysOf(other, { kitId })).toBe("blocked");
		expect(await unblock(other, { kitId })).toEqual({ ok: true });
		expect((await shelfOf(other)).need).toContain(kitId);
		expect(await profileOf(other, maker)).toEqual([second, kitId]);
		expect(await saysOf(other, { kitId })).toBe("nothing");
	});

	it("can be unblocked from their copy of the kit it was done from, once that's withdrawn", async () => {
		const { blocker, kitId, maker } = await threePeople();
		const another = await listed(maker, { name: "Another" });
		await add(blocker, kitId);
		await block(blocker, { kitId });
		await maker.t.mutation(api.kits.share.stop, { kitId, offShelf: true });
		expect((await shelfOf(blocker)).need).not.toContain(another);

		expect(await saysOf(blocker, { kitId })).toBe("blocked");
		expect(await unblock(blocker, { kitId })).toEqual({ ok: true });

		expect((await shelfOf(blocker)).need).toContain(another);
		expect(await saysOf(blocker, { kitId })).toBe("nothing");
	});
});

describe("a remix", () => {
	it("goes by who made it: someone else's from a blocked maker's stays, theirs from someone else's goes", async () => {
		const { blocker, bystander, kitId, maker, theirs } = await threePeople();
		await add(bystander, kitId);
		await add(maker, theirs);
		const putUp = async (u: SeededUser, of: Id<"kits">) => {
			const id = await remixed(u, of);
			await approved(u, id);
			return id;
		};
		const byBystander = await putUp(bystander, kitId);
		await putUp(maker, theirs);
		expect((await shelfOf(blocker)).need).toHaveLength(4);

		await block(blocker, { kitId });

		expect((await shelfOf(blocker)).need).toEqual([theirs, byBystander]);
	});
});

describe("the maker", () => {
	it("is never told: nothing they read changes, and nothing is sent", async () => {
		const { blocker, kitId, maker } = await threePeople();
		await add(blocker, kitId);
		await settle(maker);
		const reads = async () => [
			await pageOf(maker, { kitId }),
			await maker.t.query(api.kits.mine.made, {}),
			await maker.t.query(api.kits.mine.list, {}),
			await maker.t.query(api.kits.notices.list, {}),
			await admin(maker).query(api.admin.kitReports.listCases, {}),
		];
		const before = await reads();
		h.captured.length = 0;

		await block(blocker, { kitId });
		await settle(maker);

		expect(await reads()).toEqual(before);
		expect(h.captured).toEqual([]);
	});

	it("can't block themselves, and nobody can block through a kit they couldn't open", async () => {
		const { maker, other } = await setUp();
		const kitId = await listed(maker);
		const draft = await made(maker);
		const closedCode = { code: "closed", ok: false };
		expect(await block(maker, { kitId })).toEqual(closedCode);
		expect(await block(other, { kitId: draft })).toEqual(closedCode);
		const undoId = await blockToUndo(other, { kitId });
		vi.stubEnv("KITS_ENABLED", "false");
		expect(await block(other, { kitId })).toEqual(closedCode);
		expect(await undo(other, undoId)).toEqual(closedCode);
	});
});

describe("erasing", () => {
	const wipe = async (u: SeededUser) => {
		await u.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: u.profileId,
		});
		await settle(u);
	};
	const purge = async (u: SeededUser) => {
		await u.root.run((ctx) =>
			ctx.db.patch("users", u.userId, { accountStatus: "purging" })
		);
		await u.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: u.userId,
		});
		await settle(u);
	};
	/** Who still has a block, and on whom. */
	const blocks = (u: SeededUser) =>
		u.root.run(async (ctx) =>
			(await ctx.db.query("kit_maker_blocks").collect()).map(
				({ blockerId, makerUserId }) => [blockerId, makerUserId]
			)
		);

	/** The maker blocked by two people, and with a block of their own. */
	async function blocked() {
		const people = await threePeople();
		const { blocker, bystander, kitId, maker, theirs } = people;
		await block(blocker, { kitId });
		await block(blocker, { kitId: theirs });
		await block(bystander, { kitId });
		await block(maker, { kitId: theirs });
		return people;
	}

	it("a data wipe takes the blocks they made, and leaves the ones on them, whose kits stay up", async () => {
		const { blocker, bystander, kitId, maker, theirs } = await blocked();

		await wipe(maker);

		expect(await blocks(maker)).toEqual([
			[blocker.profileId, maker.profileId],
			[blocker.profileId, bystander.profileId],
			[bystander.profileId, maker.profileId],
		]);
		expect((await shelfOf(maker)).need).toContain(kitId);
		expect((await shelfOf(blocker)).need).toEqual([]);
		expect(await kindOf(blocker, { kitId })).toBe("closed");
		expect(await addTo(blocker, { kitId })).toEqual(refusedAsBlocked);
		expect(await addTo(blocker, { kitId: theirs })).toEqual(refusedAsBlocked);

		await wipe(blocker);
		expect(await blocks(maker)).toEqual([
			[bystander.profileId, maker.profileId],
		]);
	});

	it("account deletion takes the blocks they made and the ones on them, and no one else's", async () => {
		const { blocker, bystander, maker } = await blocked();

		await purge(maker);
		expect(await blocks(maker)).toEqual([
			[blocker.profileId, bystander.profileId],
		]);

		await purge(blocker);
		expect(await blocks(maker)).toEqual([]);
	});
});
