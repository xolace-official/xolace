import { type Infer, v } from "convex/values";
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
import { profilePushDevices } from "../lib/pushNotifications";
import { type kitHintValidator, SWEEP_BATCH } from "../memory/checkIns";
import {
	fittingTools,
	type MemoryAccess,
	memoryAccess,
	memoryAccessValidator,
	reachableItem,
	toolsToOffer,
} from "../memory/gate";
import {
	mayOffer,
	momentOf,
	type OfferPlace,
	offerOf,
} from "./stressExperiment";
import { kitsEnabled } from "./switch";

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

const AT_ONCE = 10;
const HINTS_WITHIN_MS = 60_000;

/** Whether one of their devices runs a build that can draw a kit item. */
async function canShowKitItem(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const devices = await profilePushDevices(ctx, profileId);
	return devices.some((device) => device.canShowKitItem);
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
			.take(SWEEP_BATCH);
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

/** Whether any kit item could be offered there, before asking which one fits. */
async function anyOfferable(
	ctx: QueryCtx,
	access: MemoryAccess,
	{ moment, source }: OfferPlace,
	now: number
): Promise<boolean> {
	if (!(await mayOffer(ctx, access.profileId, source, now))) {
		return false;
	}
	for (const tool of await toolsToOffer(ctx, access, [], now)) {
		if (await offerOf(ctx, tool, moment, now)) {
			return true;
		}
	}
	return false;
}

/** The next step of the card this check-in will open; null when it can't offer. */
async function nextStepOf(
	ctx: QueryCtx,
	rowId: Id<"event_check_ins">,
	now: number
): Promise<{
	access: MemoryAccess;
	at: OfferPlace;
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
	const at = {
		moment: momentOf(card),
		source: { card: open ?? undefined, session },
	};
	// Asked before the search, which costs; `willOffer` asks every rule after it.
	if (!(await anyOfferable(ctx, access, at, now))) {
		return null;
	}
	return {
		access,
		at,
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

/** Whether a kit item is offered there, as the app asks it, of the tools that fit. */
async function offersAmong(
	ctx: QueryCtx,
	access: MemoryAccess,
	at: OfferPlace,
	fitting: Id<"memory_items">[],
	now: number
): Promise<boolean> {
	const ranked = await toolsToOffer(ctx, access, fitting, now);
	const offer = await kitItemHere(ctx, access, at, { fitting, now, ranked });
	return offer !== null;
}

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
		return await offersAmong(ctx, step.access, step.at, fitting, now);
	},
	returns: v.boolean(),
});

type Hint = Infer<typeof kitHintValidator>;

async function hintFor(
	ctx: ActionCtx,
	rowId: Id<"event_check_ins">
): Promise<Hint | null> {
	try {
		const input = await ctx.runQuery(internal.kits.checkInHint.fitInput, {
			now: Date.now(),
			rowId,
		});
		if (!input) {
			return null;
		}
		const fitting =
			input.fitting ?? (await fittingTools(ctx, input.access, input.text));
		const offers = await ctx.runQuery(internal.kits.checkInHint.willOffer, {
			fitting,
			now: Date.now(),
			rowId,
		});
		return offers ? { fitting, rowId } : null;
	} catch (error) {
		console.error("check-in hint failed; the push goes without it", error);
		return null;
	}
}

/** Adds each hint to `hints` as it's found, until `by`. */
async function findHints(
	ctx: ActionCtx,
	hints: Hint[],
	by: number
): Promise<void> {
	const rows = await ctx.runQuery(internal.kits.checkInHint.due, {
		now: Date.now(),
	});
	for (let i = 0; i < rows.length && Date.now() < by; i += AT_ONCE) {
		const some = rows.slice(i, i + AT_ONCE);
		const found = await Promise.all(some.map((id) => hintFor(ctx, id)));
		hints.push(...found.filter((hint) => hint !== null));
	}
}

/**
 * The event check-in cron: which pushes carry the hint, then the sweep, which
 * alone sends and deletes. Nothing before the sweep may stop it, a failure or a
 * wait past `HINTS_WITHIN_MS`: an action isn't retried, and a check-in goes
 * stale within hours.
 */
export const sweep = internalAction({
	args: {},
	handler: async (ctx) => {
		const hints: Hint[] = [];
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			await Promise.race([
				findHints(ctx, hints, Date.now() + HINTS_WITHIN_MS),
				new Promise((resolve) => {
					timer = setTimeout(resolve, HINTS_WITHIN_MS);
				}),
			]);
		} catch (error) {
			console.error("check-in hints failed; the pushes go without", error);
		} finally {
			clearTimeout(timer);
		}
		await ctx.runMutation(internal.memory.checkIns.sweep, {
			hints: [...hints],
		});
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
	if (!(card && access && session !== null)) {
		return false;
	}
	const at = { moment: momentOf(card), source: { card, session } };
	return await offersAmong(ctx, access, at, outreach.kitHint ?? [], now);
}
