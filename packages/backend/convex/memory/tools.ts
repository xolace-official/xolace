import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	mutation,
	type QueryCtx,
} from "../_generated/server";
import { creditsAnchoredTool } from "../followUps/anchors";
import { sessionOfCard } from "../followUps/cardSession";
import type { KitItem } from "../kits/validators";
import { requireAuth } from "../lib/auth";
import { TOOL_LABEL } from "../rag";
import { captureMemory, planOf } from "./analytics";
import { checkInDueAt } from "./eventPolicy";
import {
	anchoredTool,
	type MemoryAccess,
	memoryAccess,
	memorySetting,
	timezoneOf,
	toolUsedBetween,
} from "./gate";
import { isTold } from "./itemPolicy";
import type { LaneItem } from "./items";
import type {
	MemoryItemTool,
	MemoryItemType,
	ToolOpens,
} from "./itemValidators";
import { isKitTool, KIT_TOOL_MARK, kitSourceOf, mayShowTool } from "./kitTools";
import { answerCredit, KIT_TOOL_WEIGHT, toolWeightAfter } from "./toolOutcomes";

const TOOL_LANE_IMPORTANCE = 1;

export function itemLaneEntry(item: {
	importance: number;
	text: string;
	tool?: MemoryItemTool;
	type: MemoryItemType;
}): { importance: number; label?: string; text: string } {
	if (item.type !== "tool") {
		return { importance: item.importance, text: item.text };
	}
	return {
		importance: TOOL_LANE_IMPORTANCE,
		label: TOOL_LABEL,
		text: item.tool ? `${item.text} ${item.tool.whenToUse}` : item.text,
	};
}

export const creditAnswer = internalMutation({
	args: { cardId: v.id("follow_up_cards") },
	handler: async (ctx, { cardId }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		if (card) {
			await creditCard(ctx, card);
		}
		return null;
	},
	returns: v.null(),
});

async function sessionlessSince(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">
): Promise<number> {
	if (card.checkInKind !== "day_after" || !card.anchorDate) {
		return card.createdAt;
	}
	const dayBegan = checkInDueAt(
		card.anchorDate,
		await timezoneOf(ctx, card.emotionalProfileId),
		0
	);
	return Math.min(dayBegan, card.createdAt);
}

type Guess = NonNullable<Doc<"memory_outcome_events">["replaced"]>;

async function creditCard(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">,
	guess: { replaced?: Guess; restore?: Guess } = {}
): Promise<void> {
	const credit = card.status === "resolved" ? answerCredit(card) : null;
	if (!credit) {
		return;
	}
	const alreadyCredited =
		(await ctx.db
			.query("memory_outcome_events")
			.withIndex("by_cardId", (q) => q.eq("cardId", card._id))
			.first()) !== null;
	const session = await sessionOfCard(ctx, card);
	const aboutCrisis =
		card.tier === "acute" || session?.safeguardLevel === "crisis";
	if (alreadyCredited || session === null || aboutCrisis) {
		return;
	}
	const access = await memoryAccess(ctx, card.emotionalProfileId, "followUp");
	if (!access.personalMemory) {
		return;
	}
	const now = Date.now();
	const answeredAt = card.resolvedAt ?? now;
	let tool: Doc<"memory_items"> | null = null;
	let started: Doc<"follow_up_cards"> | null = null;
	if (creditsAnchoredTool(card.anchorKind)) {
		tool = card.anchorItemId
			? await anchoredTool(ctx, access, card.anchorItemId, now)
			: null;
	} else if (card.helpedPick) {
		const picked = await anchoredTool(ctx, access, card.helpedPick.itemId, now);
		tool = picked && isTold(picked) ? picked : null;
	} else if (guess.restore) {
		tool = await anchoredTool(ctx, access, guess.restore.itemId, now);
		const start = guess.restore.startedCardId
			? await ctx.db.get("follow_up_cards", guess.restore.startedCardId)
			: null;
		started =
			start?.toolStarted && start.toolStarted.creditedAt === undefined
				? start
				: null;
	} else {
		started = await startedBefore(ctx, card, answeredAt);
		// The tool used before: since the session the card checks in on, or
		// since a card opened without one was made. The morning after's card
		// (#1249) is made the day after: its tool may be one used on the day.
		const since = session?.createdAt ?? (await sessionlessSince(ctx, card));
		const from = Math.min(since, started?.toolStarted?.at ?? since);
		tool = await toolUsedBetween(ctx, access, from, answeredAt);
	}
	if (!tool) {
		return;
	}
	const spends =
		started?.toolStarted &&
		(await anchoredTool(ctx, access, started.toolStarted.itemId, now))?._id ===
			tool._id
			? started
			: null;
	if (spends?.toolStarted) {
		await ctx.db.patch("follow_up_cards", spends._id, {
			toolStarted: { ...spends.toolStarted, creditedAt: now },
		});
	}
	const importance = toolWeightAfter(tool.importance, credit);
	await ctx.db.patch("memory_items", tool._id, { importance });
	await ctx.db.insert("memory_outcome_events", {
		answer: credit.answer,
		cardId: card._id,
		createdAt: now,
		emotionalProfileId: card.emotionalProfileId,
		importance,
		itemId: tool._id,
		...(guess.replaced ? { replaced: guess.replaced } : {}),
		...(session && { sessionId: session._id }),
		...(spends ? { startedCardId: spends._id } : {}),
		weightBefore: tool.importance,
	});
}

export async function creditAgain(
	ctx: MutationCtx,
	cardId: Id<"follow_up_cards">
): Promise<void> {
	const given = await creditGiven(ctx, cardId);
	if (given) {
		if (given.weightBefore === undefined) {
			return;
		}
		await takeBack(ctx, given, given.weightBefore);
	}
	const card = await ctx.db.get("follow_up_cards", cardId);
	if (!card) {
		return;
	}
	if (card.helpedPick) {
		const replaced = given
			? {
					itemId: given.itemId,
					...(given.startedCardId
						? { startedCardId: given.startedCardId }
						: {}),
				}
			: undefined;
		await creditCard(ctx, card, { replaced });
	} else {
		await creditCard(ctx, card, { restore: given?.replaced });
	}
}

const creditGiven = (ctx: QueryCtx, cardId: Id<"follow_up_cards">) =>
	ctx.db
		.query("memory_outcome_events")
		.withIndex("by_cardId", (q) => q.eq("cardId", cardId))
		.first();

export async function creditMayMove(
	ctx: QueryCtx,
	cardId: Id<"follow_up_cards">
): Promise<boolean> {
	const given = await creditGiven(ctx, cardId);
	return given === null || given.weightBefore !== undefined;
}

async function takeBack(
	ctx: MutationCtx,
	event: Doc<"memory_outcome_events">,
	weightBefore: number
): Promise<void> {
	const access = await memoryAccess(ctx, event.emotionalProfileId, "followUp");
	const tool = await anchoredTool(ctx, access, event.itemId, Date.now());
	if (tool) {
		const moved = event.importance - weightBefore;
		await ctx.db.patch("memory_items", tool._id, {
			importance: toolWeightAfter(tool.importance, {
				answer: event.answer,
				step: -moved,
			}),
		});
	}
	const started = event.startedCardId
		? await ctx.db.get("follow_up_cards", event.startedCardId)
		: null;
	if (started?.toolStarted?.creditedAt !== undefined) {
		const { at, itemId } = started.toolStarted;
		await ctx.db.patch("follow_up_cards", started._id, {
			toolStarted: { at, itemId },
		});
	}
	await ctx.db.delete("memory_outcome_events", event._id);
}

const STARTED_CARDS = 10;
export const STARTED_TOOL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

async function startedBefore(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">,
	answeredAt: number
): Promise<Doc<"follow_up_cards"> | null> {
	const earlier = await ctx.db
		.query("follow_up_cards")
		.withIndex("by_profile_status", (q) =>
			q
				.eq("emotionalProfileId", card.emotionalProfileId)
				.eq("status", "resolved")
		)
		.order("desc")
		.take(STARTED_CARDS);
	return (
		earlier.find(
			(c) =>
				c._id !== card._id &&
				c.toolStarted !== undefined &&
				c.toolStarted.creditedAt === undefined &&
				c.toolStarted.at < answeredAt &&
				c.toolStarted.at >= answeredAt - STARTED_TOOL_WINDOW_MS
		) ?? null
	);
}

/** Marks a tool used from a check-in's sheet: a kit tool only while kits are on. */
export async function markToolUsed(
	ctx: MutationCtx,
	access: MemoryAccess,
	toolId: Id<"memory_items">,
	now: number
): Promise<Id<"memory_items"> | null> {
	return (
		(await markToolUsedNow(ctx, access, toolId, now, mayShowTool))?._id ?? null
	);
}

/**
 * Marks the newest version of a told tool used; null when it isn't theirs to
 * use, or `accept` turns it down (checked before anything is written).
 */
async function markToolUsedNow(
	ctx: MutationCtx,
	access: MemoryAccess,
	toolId: Id<"memory_items">,
	now: number,
	accept: (tool: Doc<"memory_items">) => boolean = () => true
): Promise<Doc<"memory_items"> | null> {
	const tool = await anchoredTool(ctx, access, toolId, now);
	if (!(tool && isTold(tool) && accept(tool))) {
		return null;
	}
	await ctx.db.patch("memory_items", tool._id, { usedAt: now });
	return tool;
}

export const usedSignalValidator = v.union(
	v.literal("exercise_finished"),
	// A read finished, or Lantern's "helped" toggle, which marks it used and nothing more.
	v.literal("read_finished"),
	v.literal("track_listened"),
	v.literal("xolacer_requested"),
	v.literal("vent_finished"),
	v.literal("reflection_mirrored"),
	v.literal("timer_done"),
	v.literal("reached_out"),
	v.literal("did_it")
);

/**
 * A plain kit item's signals: only `kits.itemUse.markUsed` sends them, after
 * checking the kits switch, their copy and the item. Here they mark nothing.
 */
const PLAIN_ITEM_SIGNALS = new Set<UsedSignal>([
	"timer_done",
	"reached_out",
	"did_it",
]);

/**
 * A tool was used: called by a screen opened from a tool once it's finished
 * (an exercise finished, a read finished, a track listened past the
 * threshold, a Xolacer request sent, a vent finished, a reflection at its
 * mirror), never on opening (#1189). It covers the person's own tools too,
 * and does nothing with personal memory off, for a tool no longer theirs,
 * for a plain item's signal (`PLAIN_ITEM_SIGNALS`), or for a kit tool while
 * kits are switched off.
 */
export const markUsed = mutation({
	args: {
		signal: usedSignalValidator,
		toolId: v.id("memory_items"),
	},
	handler: async (ctx, { signal, toolId }) => {
		const { profile } = await requireAuth(ctx);
		if (PLAIN_ITEM_SIGNALS.has(signal)) {
			return null;
		}
		await markUsedBy(ctx, profile._id, toolId, signal, mayShowTool);
		return null;
	},
	returns: v.null(),
});

export type UsedSignal = Infer<typeof usedSignalValidator>;

/**
 * The person's own action on their own tool, as on What Xolace remembers:
 * marks it used and sends `tool_used`. Nothing with personal memory off, for
 * a tool that isn't theirs, or one `accept` turns down. True when marked.
 */
export async function markUsedBy(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	toolId: Id<"memory_items">,
	signal: UsedSignal,
	accept?: (tool: Doc<"memory_items">) => boolean
): Promise<boolean> {
	const access = await memoryAccess(ctx, profileId, "rememberScreen");
	if (!access.personalMemory) {
		return false;
	}
	const tool = await markToolUsedNow(ctx, access, toolId, Date.now(), accept);
	if (!tool) {
		return false;
	}
	const fromKit = kitSourceOf(tool);
	const kit = fromKit ? await sourceKit(ctx, fromKit.kitId) : null;
	await captureMemory(ctx, "tool_used", profileId, {
		// Stress experiments (#1244) derive this from an open card's offer.
		from_stress_experiment: false,
		item_kind: tool.tool?.opens?.kind ?? "plain",
		origin: isKitTool(tool) ? "kit" : "own",
		plan: await planOf(ctx, profileId),
		signal,
		...(kit
			? {
					kit_source: kit.shelf === "none" ? "link_only" : "shelf",
					maker_type: kit.makerType,
				}
			: {}),
	});
	return true;
}

async function sourceKit(ctx: QueryCtx, kitId: string) {
	const id = ctx.db.normalizeId("kits", kitId);
	return id ? await ctx.db.get("kits", id) : null;
}

/**
 * A kit item becomes a confirmed tool of the installer's (`source: kit`),
 * pointing at its content through `opens`, at a confirmed tool's starting
 * weight. Kit tools stay separate from matching own tools: nothing merges.
 * It goes into the tool lane (#1250), so fitting and Talk's tool block find
 * it beside their own tools, personal memory on or off (`./kitTools`).
 */
export async function addKitTool(
	ctx: MutationCtx,
	access: Pick<MemoryAccess, "profileId">,
	kit: {
		installId: Id<"kit_installs">;
		kitId: Id<"kits">;
		version: number;
	},
	item: KitItem
): Promise<Id<"memory_items">> {
	const now = Date.now();
	const opens = toolOpens(item);
	const tool = {
		howToTell: item.howToTell,
		name: item.name,
		steps: item.steps,
		whenToUse: item.whenToUse,
		...(opens ? { opens } : {}),
	};
	const id = await ctx.db.insert("memory_items", {
		createdAt: now,
		emotionalProfileId: access.profileId,
		importance: KIT_TOOL_WEIGHT,
		lastSeenAt: now,
		latest: true,
		origin: "stated",
		sightings: 1,
		...KIT_TOOL_MARK,
		source: {
			installId: kit.installId,
			itemKey: item.itemKey,
			kind: "kit",
			kitId: kit.kitId,
			version: kit.version,
		},
		status: "confirmed",
		text: item.name,
		tool,
		type: "tool",
		version: 1,
	});
	await queueKitToolLane(ctx, access.profileId, [
		{
			id,
			...itemLaneEntry({
				importance: KIT_TOOL_WEIGHT,
				text: item.name,
				tool,
				type: "tool",
			}),
		},
	]);
	return id;
}

/** Embeds kit tools into the tool lane; reruns replace an entry by its key. */
export async function queueKitToolLane(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	items: LaneItem[]
): Promise<void> {
	if (items.length === 0) {
		return;
	}
	const { generation } = await memorySetting(ctx, profileId);
	await ctx.scheduler.runAfter(0, internal.memory.items.embedItems, {
		generation,
		items,
		profileId,
	});
}

function toolOpens(item: KitItem): ToolOpens | undefined {
	if (item.kind === "plain") {
		return undefined;
	}
	return "contentKey" in item
		? { key: item.contentKey, kind: item.kind }
		: { kind: item.kind };
}

/** Deletes the credits given to items about to be erased. */
export async function purgeItemOutcomes(
	ctx: MutationCtx,
	itemIds: Id<"memory_items">[]
): Promise<void> {
	for (const itemId of itemIds) {
		const credited = await ctx.db
			.query("memory_outcome_events")
			.withIndex("by_itemId", (q) => q.eq("itemId", itemId))
			.collect();
		for (const event of credited) {
			await ctx.db.delete("memory_outcome_events", event._id);
		}
	}
}

export async function purgeSessionOutcomes(
	ctx: MutationCtx,
	sessionIds: Id<"sessions">[]
): Promise<void> {
	for (const sessionId of sessionIds) {
		const asked = await ctx.db
			.query("memory_outcome_events")
			.withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
			.collect();
		const taught = await ctx.db
			.query("memory_items")
			.withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
			.collect();
		const credited: Doc<"memory_outcome_events">[] = [];
		for (const item of taught) {
			credited.push(
				...(await ctx.db
					.query("memory_outcome_events")
					.withIndex("by_itemId", (q) => q.eq("itemId", item._id))
					.collect())
			);
		}
		for (const id of new Set([...asked, ...credited].map((e) => e._id))) {
			await ctx.db.delete("memory_outcome_events", id);
		}
	}
}
