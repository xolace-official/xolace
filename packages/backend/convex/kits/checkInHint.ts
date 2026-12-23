import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	type ActionCtx,
	internalAction,
	internalQuery,
	type QueryCtx,
} from "../_generated/server";
import { sessionOfCard } from "../followUps/cardSession";
import { checkInCard } from "../followUps/eventCheckIn";
import { fitText, kitItemHere, toolAccess } from "../followUps/nextStep";
import {
	fittingTools,
	type MemoryAccess,
	memoryAccess,
	memoryAccessValidator,
	reachableItem,
	toolsToOffer,
} from "../memory/gate";
import { isKitTool } from "../memory/kitTools";
import {
	mayOffer,
	momentOf,
	type OfferSource,
	offerOf,
} from "./stressExperiment";
import { kitsEnabled } from "./switch";
import type { ExperimentMoment } from "./validators";

/**
 * The line an event or moment check-in's push adds when its next step will
 * offer a kit item (#1252). The cron asks here first, since what fits needs a
 * search, then hands the sweep the check-ins to hint. Nothing of it is written
 * on their side: an offer counts only once shown (`./experimentCard.ts`). The
 * push asks the rules again as it goes (`hintStands`), and so does the app,
 * so a hint whose offer has gone since leaves an ordinary next step.
 */

/** Names nothing: a push is a public surface (ADR 0005). */
export const KIT_HINT = " There's one thing you could try, if you want it.";

const DUE_READ = 100;
const AT_ONCE = 10;

/** Whether one of their devices runs a build that can draw a kit item. */
async function canShowKitItem(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const devices = ctx.db
		.query("push_devices")
		.withIndex("by_profile_live", (q) =>
			q.eq("emotionalProfileId", profileId).eq("retiringSince", undefined)
		);
	for await (const device of devices) {
		if (device.canShowKitItem) {
			return true;
		}
	}
	return false;
}

/** The due check-ins a hint could go with, before any rule about offers. */
export const due = internalQuery({
	args: { now: v.number() },
	handler: async (ctx, { now }) => {
		if (!kitsEnabled()) {
			return [];
		}
		const rows = await ctx.db
			.query("event_check_ins")
			.withIndex("by_dueAt", (q) => q.lte("dueAt", now))
			.take(DUE_READ);
		const ids: Id<"event_check_ins">[] = [];
		for (const row of rows) {
			if (
				row.kind !== "day_after" &&
				(await canShowKitItem(ctx, row.emotionalProfileId))
			) {
				ids.push(row._id);
			}
		}
		return ids;
	},
	returns: v.array(v.id("event_check_ins")),
});

/** The next step of the card this check-in will open; null when it can't offer. */
async function nextStepOf(
	ctx: QueryCtx,
	rowId: Id<"event_check_ins">,
	now: number
): Promise<{
	access: MemoryAccess;
	at: { moment: ExperimentMoment; source: OfferSource };
	fitting?: Id<"memory_items">[];
	text: string;
} | null> {
	const row = await ctx.db.get("event_check_ins", rowId);
	if (!row) {
		return null;
	}
	const profileId = row.emotionalProfileId;
	const reader = await memoryAccess(ctx, profileId, "eventCheckIn");
	const item = await reachableItem(ctx, reader, row.itemId, now);
	if (!item) {
		return null;
	}
	const checkIn = {
		date: row.date,
		kind: item.moment ? ("moment" as const) : ("day_of" as const),
	};
	const opened = await checkInCard(ctx, reader, item, checkIn, now);
	const { open } = opened;
	const access = open
		? await toolAccess(ctx, open)
		: await memoryAccess(ctx, profileId, "followUp");
	const session = open ? await sessionOfCard(ctx, open) : undefined;
	if (!access?.personalMemory || session === null) {
		return null;
	}
	const card = opened.open ?? opened.fields;
	const source = { card: open ?? undefined, session };
	// Asked before the search, which costs; `willOffer` asks every rule after it.
	if (
		!(
			(await mayOffer(ctx, profileId, source, now)) &&
			(await toolsToOffer(ctx, access, [], now)).some(isKitTool)
		)
	) {
		return null;
	}
	return {
		access,
		at: { moment: momentOf(card), source },
		...(open?.fittingTools && { fitting: open.fittingTools }),
		text: await fitText(ctx, access, { card, session }, now),
	};
}

/** What to fit their tools to, or null when no item could be offered. */
export const fitInput = internalQuery({
	args: { now: v.number(), rowId: v.id("event_check_ins") },
	handler: async (ctx, { now, rowId }) => {
		const step = await nextStepOf(ctx, rowId, now);
		return (
			step && { access: step.access, fitting: step.fitting, text: step.text }
		);
	},
	returns: v.union(
		v.object({
			access: memoryAccessValidator,
			/** Already fitted: a session's card this check-in will open. */
			fitting: v.optional(v.array(v.id("memory_items"))),
			text: v.string(),
		}),
		v.null()
	),
});

/** Whether an answer that reads as still would be offered a kit item. */
export const willOffer = internalQuery({
	args: {
		fitting: v.array(v.id("memory_items")),
		now: v.number(),
		rowId: v.id("event_check_ins"),
	},
	handler: async (ctx, { fitting, now, rowId }) => {
		const step = await nextStepOf(ctx, rowId, now);
		if (!step) {
			return false;
		}
		const ranked = await toolsToOffer(ctx, step.access, fitting, now);
		return (
			(await kitItemHere(ctx, step.access, step.at, {
				fitting,
				now,
				ranked,
			})) !== null
		);
	},
	returns: v.boolean(),
});

async function hinted(
	ctx: ActionCtx,
	rowId: Id<"event_check_ins">
): Promise<boolean> {
	try {
		const input = await ctx.runQuery(internal.kits.checkInHint.fitInput, {
			now: Date.now(),
			rowId,
		});
		return (
			input !== null &&
			(await ctx.runQuery(internal.kits.checkInHint.willOffer, {
				fitting:
					input.fitting ?? (await fittingTools(ctx, input.access, input.text)),
				now: Date.now(),
				rowId,
			}))
		);
	} catch (error) {
		console.error("check-in hint failed; the push goes without it", error);
		return false;
	}
}

/**
 * The event check-in cron: which pushes carry the hint, then the sweep. The
 * sweep alone sends and deletes, so a run cut short here is only a late one.
 */
export const sweep = internalAction({
	args: {},
	handler: async (ctx) => {
		const hints: Id<"event_check_ins">[] = [];
		const rows = await ctx.runQuery(internal.kits.checkInHint.due, {
			now: Date.now(),
		});
		for (let i = 0; i < rows.length; i += AT_ONCE) {
			const some = rows.slice(i, i + AT_ONCE);
			const kept = await Promise.all(some.map((id) => hinted(ctx, id)));
			hints.push(...some.filter((_, n) => kept[n]));
		}
		await ctx.runMutation(internal.memory.checkIns.sweep, { hints });
		return null;
	},
	returns: v.null(),
});

/**
 * Whether a push queued with the hint may still say it: it can wait out quiet
 * hours, and an escalation or a delisting lands in between.
 */
export async function hintStands(
	ctx: QueryCtx,
	outreach: Doc<"outreach">,
	now: number
): Promise<boolean> {
	const card =
		outreach.kitHint && outreach.followUpId
			? await ctx.db.get("follow_up_cards", outreach.followUpId)
			: null;
	const access = card && (await toolAccess(ctx, card));
	const session = card && (await sessionOfCard(ctx, card));
	if (
		!(
			card &&
			access &&
			session !== null &&
			(await mayOffer(ctx, card.emotionalProfileId, { card, session }, now))
		)
	) {
		return false;
	}
	for (const tool of await toolsToOffer(ctx, access, [], now)) {
		if (await offerOf(ctx, tool, momentOf(card), now)) {
			return true;
		}
	}
	return false;
}
