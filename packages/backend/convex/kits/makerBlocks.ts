import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { offShelfUnchecked } from "./links";
import { type ClientMaker, makerTypeNow } from "./remix";

/**
 * Who someone blocked as a kit's maker (#1253). It hides that person's kits
 * from them, and keeps those kits' updates and items from being offered to
 * them. What they installed stays theirs, and the maker is never told. What
 * shows a kit or its updates asks `isBlocked`, or `blockedAmong` for a list,
 * and what offers an item of theirs unasked asks `makerBlocked`. A remix's
 * credit doesn't: it's the remix that's shown.
 */

type ProfileId = Id<"emotional_profiles">;
type Block = Doc<"kit_maker_blocks">;

/** More makers than anyone will block. */
const BLOCKS_READ = 500;
const BATCH = 50;

/** The kits a block was done from, in the row's first shape too (`kitIds`). */
const fromOf = ({ from, kitIds = [] }: Block): NonNullable<Block["from"]> =>
	from ?? kitIds.map((kitId) => ({ kitId }));

const doneFrom = (block: Block, { _id }: Doc<"kits">): boolean =>
	fromOf(block).some(({ kitId }) => kitId === _id);

const blockOn = (ctx: QueryCtx, blockerId: ProfileId, makerUserId: ProfileId) =>
	ctx.db
		.query("kit_maker_blocks")
		.withIndex("by_blockerId_and_makerUserId", (q) =>
			q.eq("blockerId", blockerId).eq("makerUserId", makerUserId)
		)
		.unique();

const blocksBy = (ctx: QueryCtx, blockerId: ProfileId) =>
	ctx.db
		.query("kit_maker_blocks")
		.withIndex("by_blockerId_and_makerUserId", (q) =>
			q.eq("blockerId", blockerId)
		)
		.take(BLOCKS_READ);

/**
 * Whether a kit shows its maker as a person: made as one, or a Xolacer's that
 * doesn't say so, out of good standing or in words Xolace never checked.
 */
async function showsAPerson(ctx: QueryCtx, kit: Doc<"kits">): Promise<boolean> {
	const type = await makerTypeNow(ctx, kit);
	if (type !== "xolacer") {
		return type === "user";
	}
	const live =
		kit.liveVersionId && (await ctx.db.get("kit_versions", kit.liveVersionId));
	return Boolean(live && offShelfUnchecked(kit, live));
}

/**
 * Whether a block on its maker covers a kit: any it was done from, and every
 * other that shows a person. What they show as a Xolacer stays, or its going
 * would say who made the ones that don't.
 */
const covers = async (
	ctx: QueryCtx,
	block: Block,
	kit: Doc<"kits">
): Promise<boolean> => doneFrom(block, kit) || (await showsAPerson(ctx, kit));

/** The same as `isBlocked` for a list of kits, with who they blocked read once. */
export async function blockedAmong(
	ctx: QueryCtx,
	profileId: ProfileId
): Promise<(kit: Doc<"kits">) => Promise<boolean>> {
	const blocks = await blocksBy(ctx, profileId);
	const byMaker = new Map(blocks.map((block) => [block.makerUserId, block]));
	return async (kit) => {
		const block = kit.makerUserId && byMaker.get(kit.makerUserId);
		return block ? await covers(ctx, block, kit) : false;
	};
}

/**
 * Whether this person blocked the maker of this kit, whatever the kit shows them
 * as now. For offers (`offerOf`), which are never to come from someone they
 * blocked: one that doesn't come says nothing of who made the kit.
 */
export async function makerBlocked(
	ctx: QueryCtx,
	profileId: ProfileId,
	{ makerUserId }: Doc<"kits">
): Promise<boolean> {
	return Boolean(makerUserId && (await blockOn(ctx, profileId, makerUserId)));
}

/** Whether a block of theirs on its maker covers this kit (`covers`). */
export async function isBlocked(
	ctx: QueryCtx,
	profileId: ProfileId,
	kit: Doc<"kits">
): Promise<boolean> {
	const block =
		kit.makerUserId && (await blockOn(ctx, profileId, kit.makerUserId));
	return block ? await covers(ctx, block, kit) : false;
}

/**
 * What someone may do about the maker of a kit, going by `shown`, the maker as
 * the kit shows them to this person: `can_block` one it names as a person, so not
 * the team, a partner, a Xolacer or "a former maker"; `blocked` when they did.
 * On a kit that names nobody it's said only where they did it, since anywhere
 * else it would say whose that kit is.
 */
export async function makerBlockFor(
	ctx: QueryCtx,
	profileId: ProfileId,
	kit: Doc<"kits">,
	shown: ClientMaker
): Promise<"blocked" | "can_block" | null> {
	if (!kit.makerUserId || kit.makerUserId === profileId) {
		return null;
	}
	const named = shown.type === "user" && shown.credit?.kind === "person";
	const block = await blockOn(ctx, profileId, kit.makerUserId);
	if (
		block &&
		(doneFrom(block, kit) || (named && (await covers(ctx, block, kit))))
	) {
		return "blocked";
	}
	return named ? "can_block" : null;
}

/**
 * Blocks the maker of a kit `makerBlockFor` says they can. Returns what undoes
 * this one block (`undoBlock`): random, never the row's id, which would be the
 * same from two kits of one maker and so say they share one.
 */
export async function blockMaker(
	ctx: MutationCtx,
	blockerId: ProfileId,
	{ _id: kitId, makerUserId }: Doc<"kits">
): Promise<string | undefined> {
	if (!makerUserId) {
		return;
	}
	const block = await blockOn(ctx, blockerId, makerUserId);
	const undoId = crypto.randomUUID();
	if (block) {
		// Theirs from another kit, which doesn't cover this one: that one stays covered.
		await ctx.db.patch("kit_maker_blocks", block._id, {
			from: [...fromOf(block), { kitId, undoId }],
			kitIds: undefined,
		});
		return undoId;
	}
	await ctx.db.insert("kit_maker_blocks", {
		blockerId,
		createdAt: Date.now(),
		from: [{ kitId, undoId }],
		makerUserId,
	});
	return undoId;
}

/**
 * Takes back one block of theirs, by what `blockMaker` returned for it: only the
 * kit it was done from, and the whole block once no other is left. Looked up
 * among their own, so no one else's can go. Nothing once it's already gone.
 */
export async function undoBlock(
	ctx: MutationCtx,
	blockerId: ProfileId,
	undoId: string
): Promise<void> {
	const blocks = await blocksBy(ctx, blockerId);
	const block = blocks.find((each) =>
		fromOf(each).some((one) => one.undoId === undoId)
	);
	if (!block) {
		return;
	}
	const left = fromOf(block).filter((one) => one.undoId !== undoId);
	if (left.length > 0) {
		await ctx.db.patch("kit_maker_blocks", block._id, { from: left });
	} else {
		await ctx.db.delete("kit_maker_blocks", block._id);
	}
}

/** Lifts the whole block on a kit's maker, whichever kits it was done from. */
export async function unblockMaker(
	ctx: MutationCtx,
	blockerId: ProfileId,
	{ makerUserId }: Doc<"kits">
): Promise<void> {
	const block = makerUserId && (await blockOn(ctx, blockerId, makerUserId));
	if (block) {
		await ctx.db.delete("kit_maker_blocks", block._id);
	}
}

async function dropBlocks(ctx: MutationCtx, blocks: Block[]): Promise<boolean> {
	for (const { _id } of blocks) {
		await ctx.db.delete("kit_maker_blocks", _id);
	}
	return blocks.length === BATCH;
}

/** Account deletion and a data wipe: the blocks they made. True while more remain. */
export const drainBlocksMade = async (
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> =>
	await dropBlocks(
		ctx,
		await ctx.db
			.query("kit_maker_blocks")
			.withIndex("by_blockerId_and_makerUserId", (q) =>
				q.eq("blockerId", profileId)
			)
			.take(BATCH)
	);

/**
 * Account deletion alone: the blocks on them. A data wipe leaves a maker's kits
 * on the shelf, so dropping these there would show the kits again to whoever
 * blocked them. True while more remain.
 */
export const drainBlocksOnMaker = async (
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> =>
	await dropBlocks(
		ctx,
		await ctx.db
			.query("kit_maker_blocks")
			.withIndex("by_makerUserId", (q) => q.eq("makerUserId", profileId))
			.take(BATCH)
	);
