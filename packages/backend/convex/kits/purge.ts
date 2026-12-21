import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { purgeKitToolsPage } from "../memory/items";

const CARDS_PAGE = 100;

/**
 * The one kit purge (#1236): uninstall, removing an item, the data wipe and
 * account deletion all run it, and takedown and item takedown (#1247) start
 * it the same way. The installed copy (or the item's entry) leaves their kits
 * at once; a `kit_purges` row then takes, in batches, every version of the
 * tool chains with that install id and their item-lane entries, outcome events
 * and planned check-ins (`purgeKitToolsPage`), then clears what follow-up
 * cards still say about those tools: a tool anchor, fitting tools, a pick, a
 * start, and a tool anchor's answer and planned nudge. Nothing with that
 * install id is left.
 */
export async function startPurge(
	ctx: MutationCtx,
	install: { _id: string; emotionalProfileId: Id<"emotional_profiles"> },
	item?: { chainId: Id<"memory_items">; itemKey: string }
): Promise<Id<"kit_purges">> {
	return await ctx.db.insert("kit_purges", {
		createdAt: Date.now(),
		deleted: [],
		emotionalProfileId: install.emotionalProfileId,
		installId: install._id,
		phase: "tools",
		...(item ? { chainId: item.chainId, itemKey: item.itemKey } : {}),
	});
}

/** A purge run on its own, in scheduled batches until it's done. */
export async function schedulePurge(
	ctx: MutationCtx,
	purgeId: Id<"kit_purges">
): Promise<void> {
	await ctx.scheduler.runAfter(0, internal.kits.purge.step, { purgeId });
}

export const step = internalMutation({
	args: { purgeId: v.id("kit_purges") },
	handler: async (ctx, { purgeId }) => {
		const purge = await ctx.db.get("kit_purges", purgeId);
		// Erasure may have finished it in the meantime.
		if (purge && (await purgePage(ctx, purge))) {
			await schedulePurge(ctx, purgeId);
		}
		return null;
	},
	returns: v.null(),
});

/** One batch of a purge; true while more remain. The row goes when it's done. */
export async function purgePage(
	ctx: MutationCtx,
	purge: Doc<"kit_purges">
): Promise<boolean> {
	if (purge.phase === "tools") {
		const page = await purgeKitToolsPage(
			ctx,
			purge.emotionalProfileId,
			{
				installId: purge.installId,
				...(purge.chainId ? { chainId: purge.chainId } : {}),
				...(purge.itemKey === undefined ? {} : { itemKey: purge.itemKey }),
			},
			purge.toolsCursor ?? null
		);
		const deleted = [...purge.deleted, ...page.deleted];
		if (!page.isDone) {
			await ctx.db.patch("kit_purges", purge._id, {
				deleted,
				...(page.continueCursor ? { toolsCursor: page.continueCursor } : {}),
			});
			return true;
		}
		if (deleted.length === 0) {
			await ctx.db.delete("kit_purges", purge._id);
			return false;
		}
		await ctx.db.patch("kit_purges", purge._id, { deleted, phase: "cards" });
		return true;
	}
	const page = await ctx.db
		.query("follow_up_cards")
		.withIndex("by_profile_created", (q) =>
			q.eq("emotionalProfileId", purge.emotionalProfileId)
		)
		.paginate({ cursor: purge.cardsCursor ?? null, numItems: CARDS_PAGE });
	const gone = new Set<Id<"memory_items">>(purge.deleted);
	for (const card of page.page) {
		await clearToolsOnCard(ctx, card, gone);
	}
	if (page.isDone) {
		await ctx.db.delete("kit_purges", purge._id);
		return false;
	}
	await ctx.db.patch("kit_purges", purge._id, {
		cardsCursor: page.continueCursor,
	});
	return true;
}

/**
 * What a card says about purged tools, gone: an anchor on one (the card then
 * asks its plain question), fitting tools, a "What helped?" pick and a start,
 * and an outcome event's note of moving credit off one.
 */
async function clearToolsOnCard(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">,
	gone: ReadonlySet<Id<"memory_items">>
): Promise<void> {
	const namesGoneTool = (stamp: { itemId: Id<"memory_items"> } | undefined) =>
		stamp !== undefined && gone.has(stamp.itemId);
	const anchored =
		card.anchorItemId !== undefined && gone.has(card.anchorItemId);
	const fitting = card.fittingTools?.filter((id) => !gone.has(id));
	const fittingChanged = fitting?.length !== card.fittingTools?.length;
	const picked = namesGoneTool(card.helpedPick);
	const pickUndone = namesGoneTool(card.helpedPickUndone);
	const started = namesGoneTool(card.toolStarted);
	if (!(anchored || fittingChanged || picked || pickUndone || started)) {
		return;
	}
	await ctx.db.patch("follow_up_cards", card._id, {
		// The anchor's answer and its planned nudge go with it, as memory's purge clears them.
		...(anchored
			? {
					anchorAnswer: undefined,
					anchorDate: undefined,
					anchorItemId: undefined,
					anchorKind: undefined,
					anchorQuestion: undefined,
					anchorQuestionAfter: undefined,
					nudgeAt: undefined,
				}
			: {}),
		...(fittingChanged ? { fittingTools: fitting } : {}),
		...(picked ? { helpedPick: undefined } : {}),
		...(pickUndone ? { helpedPickUndone: undefined } : {}),
		...(started ? { toolStarted: undefined } : {}),
	});
	const credited = await ctx.db
		.query("memory_outcome_events")
		.withIndex("by_cardId", (q) => q.eq("cardId", card._id))
		.collect();
	for (const event of credited) {
		if (event.replaced && gone.has(event.replaced.itemId)) {
			await ctx.db.patch("memory_outcome_events", event._id, {
				replaced: undefined,
			});
		}
	}
}
