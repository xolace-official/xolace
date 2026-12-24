import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { purgeKitToolsPage } from "../memory/items";
import { forgetExperiment } from "./experimentCard";
import type { InstallItem } from "./validators";
import { flagBeforeGone } from "./watchCrises";

const CARDS_PAGE = 100;

/**
 * The one kit purge (#1236). Uninstall, the data wipe, account deletion and
 * takedown (#1248) call `purgeInstall`; removing an item and item takedown call
 * `purgeItem`. Each takes the installed kit (or the item's entry) out of their
 * kits at once; a `kit_purges` row then takes, in scheduled batches, every
 * version of the tool chains with that install id and their item-lane entries,
 * outcome events and planned check-ins (`purgeKitToolsPage`), then clears what
 * follow-up cards still say about those tools: a tool anchor with its answer
 * and planned nudge, fitting tools, a pick, a start, and an outcome event's
 * note of moving credit off one, and what a live Talk's tool block holds of
 * them (#1250). Nothing with that install id is left.
 *
 * Each batch runs one paginated query, and Convex allows one per function: a
 * mutation calls `purgePage` at most once, and never beside another paginating
 * step.
 */
async function startPurge(
	ctx: MutationCtx,
	install: { _id: string; emotionalProfileId: Id<"emotional_profiles"> },
	{
		item,
		schedule = true,
		takedownId,
	}: {
		item?: { chainId: Id<"memory_items">; itemKey: string };
		schedule?: boolean;
		takedownId?: Id<"kit_takedowns">;
	} = {}
): Promise<void> {
	const purgeId = await ctx.db.insert("kit_purges", {
		createdAt: Date.now(),
		deleted: [],
		emotionalProfileId: install.emotionalProfileId,
		installId: install._id,
		phase: "tools",
		...(item ? { chainId: item.chainId, itemKey: item.itemKey } : {}),
		...(takedownId ? { takedownId } : {}),
	});
	if (schedule) {
		await ctx.scheduler.runAfter(0, internal.kits.purge.step, { purgeId });
	}
}

/**
 * Their installed kit gone: the record now, its tools in batches. Erasure
 * passes `schedule: false` and runs the batches itself (`purgePage`), so no
 * scheduled step pages the same tools beside it.
 */
export async function purgeInstall(
	ctx: MutationCtx,
	install: Doc<"kit_installs">,
	options: { schedule?: boolean; takedownId?: Id<"kit_takedowns"> } = {}
): Promise<void> {
	if (options.schedule !== false) {
		await flagBeforeGone(ctx, install);
	}
	await ctx.db.delete("kit_installs", install._id);
	await startPurge(ctx, install, options);
}

/**
 * One item of their installed kit gone: its entry stays, marked removed, so an
 * update leaves it removed and it can be added back; its tool chain goes in
 * batches. A tool of the maker's own (`own`) stays theirs, all of it.
 */
export async function purgeItem(
	ctx: MutationCtx,
	install: Doc<"kit_installs">,
	entry: InstallItem,
	takedownId?: Id<"kit_takedowns">
): Promise<void> {
	await ctx.db.patch("kit_installs", install._id, {
		items: install.items.map((i) =>
			i.itemKey === entry.itemKey
				? {
						itemKey: entry.itemKey,
						...(entry.own ? { own: entry.own } : {}),
						...(entry.goneToolId ? { goneToolId: entry.goneToolId } : {}),
						removed: true,
						toolId: entry.toolId,
						version: entry.version,
					}
				: i
		),
	});
	if (!entry.own) {
		await purgeItemTool(ctx, install, entry, takedownId);
	}
}

/** The kit tool one item of their installed kit became, gone in batches. */
export async function purgeItemTool(
	ctx: MutationCtx,
	install: Doc<"kit_installs">,
	entry: InstallItem,
	takedownId?: Id<"kit_takedowns">
): Promise<void> {
	await flagBeforeGone(ctx, install, entry.itemKey);
	await startPurge(ctx, install, {
		item: { chainId: entry.toolId, itemKey: entry.itemKey },
		takedownId,
	});
}

/**
 * Erasure only: kit tools no installed kit points at any more (their install
 * id is all that's left), purged as an install's would be. Erasure runs its
 * batches, so nothing is scheduled.
 */
export async function purgeLeftOverTools(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	installId: string
): Promise<void> {
	await startPurge(
		ctx,
		{ _id: installId, emotionalProfileId: profileId },
		{ schedule: false }
	);
}

/**
 * A takedown is finished once every copy lost it and none of the purges that
 * started is left (#1248): whichever ends last says so.
 */
export async function finishTakedown(
	ctx: MutationCtx,
	takedownId: Id<"kit_takedowns">
): Promise<void> {
	const takedown = await ctx.db.get("kit_takedowns", takedownId);
	if (takedown?.copiesGoneAt === undefined || takedown.purgedAt !== undefined) {
		return;
	}
	const left = await ctx.db
		.query("kit_purges")
		.withIndex("by_takedownId", (q) => q.eq("takedownId", takedownId))
		.first();
	if (!left) {
		await ctx.db.patch("kit_takedowns", takedownId, { purgedAt: Date.now() });
	}
}

/** Nothing left of what this purge was for. */
async function endPurge(
	ctx: MutationCtx,
	{ _id, takedownId }: Doc<"kit_purges">
): Promise<void> {
	await ctx.db.delete("kit_purges", _id);
	if (takedownId) {
		await finishTakedown(ctx, takedownId);
	}
}

export const step = internalMutation({
	args: { purgeId: v.id("kit_purges") },
	handler: async (ctx, { purgeId }) => {
		const purge = await ctx.db.get("kit_purges", purgeId);
		// Erasure may have finished it in the meantime.
		if (purge && (await purgePage(ctx, purge))) {
			await ctx.scheduler.runAfter(0, internal.kits.purge.step, { purgeId });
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
			await endPurge(ctx, purge);
			return false;
		}
		await clearToolsInTalk(ctx, purge.emotionalProfileId, new Set(deleted));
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
		await endPurge(ctx, purge);
		return false;
	}
	await ctx.db.patch("kit_purges", purge._id, {
		cardsCursor: page.continueCursor,
	});
	return true;
}

const LIVE_TALKS = 50;

/**
 * What a live Talk holds of purged tools, gone (#1250): their lines in its
 * tool block, and its one kit item, so a new one may show.
 */
async function clearToolsInTalk(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	gone: ReadonlySet<Id<"memory_items">>
): Promise<void> {
	const talks = await ctx.db
		.query("sessions")
		.withIndex("by_profile_state", (q) =>
			q.eq("emotionalProfileId", profileId).eq("state", "initiated")
		)
		.order("desc")
		.take(LIVE_TALKS);
	for (const talk of talks) {
		const held = talk.talkRecall;
		const tools = held?.tools?.filter((t) => !gone.has(t.id));
		const kitGone = talk.talkKit !== undefined && gone.has(talk.talkKit.toolId);
		if (kitGone || tools?.length !== held?.tools?.length) {
			await ctx.db.patch("sessions", talk._id, {
				...(kitGone ? { talkKit: undefined } : {}),
				...(held
					? { talkRecall: { ...held, ...(tools ? { tools } : {}) } }
					: {}),
			});
		}
	}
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
	if (anchored) {
		await forgetExperiment(ctx, card);
	}
	if (anchored || fittingChanged || picked || pickUndone || started) {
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
	}
	// Credit moved off a purged tool can sit on a card that names none of them.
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
