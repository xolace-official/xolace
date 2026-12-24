import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { type MutationCtx, mutation } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import {
	closed,
	done,
	installOf,
	refused,
	shownUnchecked,
} from "./installItems";
import {
	blockMaker,
	makerBlockFor,
	unblockMaker,
	undoBlock,
} from "./makerBlocks";
import { clientMaker } from "./remix";
import { type KitAt, kitArgs, theirKit } from "./report";
import { kitsEnabled } from "./switch";

/**
 * "Block ‹name›" on a person's kit, and back (#1253). The app names the kit,
 * by its id or the link it opened, and is never given its maker's id.
 */

const blockRefused = v.object({
	code: v.union(
		/** Kits are off, or it's their own or nothing they could have opened. */
		v.literal("closed"),
		/** The team's, a partner's or a Xolacer's, or one that names nobody. */
		v.literal("not_blockable")
	),
	ok: v.literal(false),
});

/** The kit they mean, and what they may do about its maker as they're shown it. */
async function makerOf(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	at: KitAt
) {
	const found = kitsEnabled() ? await theirKit(ctx, profileId, at) : null;
	const version = found && (await ctx.db.get("kit_versions", found.versionId));
	if (!version) {
		return null;
	}
	const { kit } = found;
	const install = await installOf(ctx, profileId, kit._id);
	const shown = await clientMaker(ctx, kit, version, {
		unchecked: await shownUnchecked(ctx, { install, kit, version }, profileId),
		viewerId: profileId,
	});
	return { kit, state: await makerBlockFor(ctx, profileId, kit, shown) };
}

export const block = mutation({
	args: kitArgs,
	handler: async (ctx, at) => {
		const { profile } = await requireAuth(ctx);
		const maker = await makerOf(ctx, profile._id, at);
		if (!maker?.state) {
			return maker ? refused("not_blockable") : closed;
		}
		const undoId =
			maker.state === "can_block"
				? await blockMaker(ctx, profile._id, maker.kit)
				: undefined;
		return { ...done, undoId };
	},
	returns: v.union(
		v.object({
			ok: v.literal(true),
			/** What `undo` takes to reverse this. Unset when they were blocked already. */
			undoId: v.optional(v.string()),
		}),
		blockRefused
	),
});

/**
 * Undo, right after a block: takes back that one alone, so an earlier block on
 * the same maker stays. `unblock` lifts all of it.
 */
export const undo = mutation({
	args: { undoId: v.string() },
	handler: async (ctx, { undoId }) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return closed;
		}
		await undoBlock(ctx, profile._id, undoId);
		return done;
	},
	returns: v.union(
		v.object({ ok: v.literal(true) }),
		v.object({ code: v.literal("closed"), ok: v.literal(false) })
	),
});

export const unblock = mutation({
	args: kitArgs,
	handler: async (ctx, at) => {
		const { profile } = await requireAuth(ctx);
		const maker = await makerOf(ctx, profile._id, at);
		if (!maker?.state) {
			return maker ? refused("not_blockable") : closed;
		}
		if (maker.state === "blocked") {
			await unblockMaker(ctx, profile._id, maker.kit);
		}
		return done;
	},
	returns: v.union(v.object({ ok: v.literal(true) }), blockRefused),
});
