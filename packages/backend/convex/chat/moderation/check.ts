import { type Infer, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
} from "../../_generated/server";
import {
	blockMessage,
	messageById,
	messageInContext,
	pendingSince,
	releaseMessage,
} from "../core/delivery";
import { blockReasonValidator } from "../validators";
import { checksOf, FAIL_OPEN_AFTER_MS } from "./ask";
import { startHelp } from "./crisis";
import { evidenceValidator, forOpenAI } from "./evidence";
import { startRecheck } from "./recheck";
import { checkValidator, findingsFields } from "./validators";
import { CHECKS, everyCheckAnswered, recordVerdict } from "./verdicts";

/** The check before delivery (`docs/plan/chat-v1.md` §3.2, ADR 0017). */

/** The messages before it that the Decisions API reads with it. */
const EARLIER_MESSAGES = 10;
/** A message waiting this long has lost its jobs. */
const STUCK_AFTER_MS = 60_000;
const BATCH = 100;

/** Starts the check of a pending message, and the clock it runs against. */
export async function startCheck(
	ctx: MutationCtx,
	itemId: Id<"chat_items">
): Promise<void> {
	await ctx.scheduler.runAfter(0, internal.chat.moderation.check.run, {
		itemId,
	});
	await ctx.scheduler.runAfter(
		FAIL_OPEN_AFTER_MS,
		internal.chat.moderation.check.failOpen,
		{ itemId }
	);
}

/** Each check settles as it lands; one that lands after a decision is only recorded. */
export const run = internalAction({
	args: {
		/** Only these: a recheck's (`recheck.ts`). */
		checks: v.optional(v.array(checkValidator)),
		itemId: v.id("chat_items"),
	},
	handler: async (ctx, { checks, itemId }) => {
		const input: Infer<typeof evidenceValidator> | null = await ctx.runQuery(
			internal.chat.moderation.check.inputOf,
			{ itemId }
		);
		if (!input) {
			return null;
		}
		const ask = checksOf(input);
		await Promise.all(
			(checks ?? CHECKS).map(async (check) => {
				await ctx.runMutation(internal.chat.moderation.check.settle, {
					...(await ask[check]()),
					check,
					itemId,
				});
			})
		);
		return null;
	},
	returns: v.null(),
});

/** What the checks read. Null once the message is gone. */
export const inputOf = internalQuery({
	args: { itemId: v.id("chat_items") },
	handler: async (ctx, { itemId }) => {
		const found = await messageInContext(ctx, itemId, EARLIER_MESSAGES);
		return (
			found && {
				earlier: found.earlier.map(forOpenAI),
				message: forOpenAI(found.message),
			}
		);
	},
	returns: v.union(v.null(), evidenceValidator),
});

/** Lets a message through that no check decided on, says so, and has it checked again. */
async function releaseUndecided(
	ctx: MutationCtx,
	item: Doc<"chat_items"> | null,
	source: "fallback" | "backstop"
) {
	if (item && (await releaseMessage(ctx, item._id, Date.now()))) {
		await recordVerdict(ctx, item, {
			categories: [],
			decision: "release",
			scores: {},
			source,
		});
	}
	// Blocked for its contact details, it may still hold a crisis: one only moderation has
	// heard, which counts from now on, or one nothing has.
	if (item) {
		await startHelp(ctx, item._id, true);
		await startRecheck(ctx, item._id);
	}
}

/** Runs when the time is up. A message already decided on stays as it is. */
export const failOpen = internalMutation({
	args: { itemId: v.id("chat_items") },
	handler: async (ctx, { itemId }) => {
		await releaseUndecided(ctx, await messageById(ctx, itemId), "fallback");
		return null;
	},
	returns: v.null(),
});

/** The cron's: lets through what is still waiting because its jobs never ran. */
export const releaseStuck = internalMutation({
	args: {},
	handler: async (ctx) => {
		const stuck = await pendingSince(ctx, Date.now() - STUCK_AFTER_MS, BATCH);
		for (const item of stuck) {
			await releaseUndecided(ctx, item, "backstop");
		}
		if (stuck.length === BATCH) {
			await ctx.scheduler.runAfter(
				0,
				internal.chat.moderation.check.releaseStuck,
				{}
			);
		}
		return null;
	},
	returns: v.null(),
});

/**
 * One check's result: it blocks, or it is the last of three full answers and lets the message
 * through. One that failed, or left a question open, leaves that to the fallback.
 */
export const settle = internalMutation({
	args: {
		...findingsFields,
		check: checkValidator,
		itemId: v.id("chat_items"),
		reason: v.optional(blockReasonValidator),
	},
	handler: async (ctx, { check, itemId, reason, ...findings }) => {
		const item = await messageById(ctx, itemId);
		if (!item) {
			return null;
		}
		let decision: Doc<"moderation_verdicts">["decision"] = "none";
		if (reason) {
			if (await blockMessage(ctx, itemId, reason)) {
				decision = "block";
			}
		} else if (
			!findings.failed &&
			(await everyCheckAnswered(ctx, itemId, check)) &&
			(await releaseMessage(ctx, itemId, Date.now()))
		) {
			decision = "release";
		}
		await recordVerdict(ctx, item, {
			...findings,
			decision,
			late: item.state === "released" || undefined,
			source: check,
		});
		await startHelp(
			ctx,
			itemId,
			Date.now() >= item.createdAt + FAIL_OPEN_AFTER_MS
		);
		return null;
	},
	returns: v.null(),
});
