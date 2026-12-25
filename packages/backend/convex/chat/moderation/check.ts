import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
} from "../../_generated/server";
import { askPredicates } from "../../ai/providers/decisions";
import { requestModeration } from "../../ai/providers/moderation";
import {
	blockMessage,
	messageById,
	messageInContext,
	pendingSince,
	releaseMessage,
	type Said,
} from "../core/delivery";
import { blockReasonValidator } from "../validators";
import {
	contactFindings,
	decisionsFindings,
	moderationFindings,
	QUESTIONS,
} from "./rules";
import { findingsFields } from "./tables";
import { everyCheckIn, recordVerdict } from "./verdicts";

/** The check before delivery (`docs/plan/chat-v1.md` §3.2, ADR 0017). */

/** Past this, a message nothing has decided on is let through. */
const FAIL_OPEN_AFTER_MS = 1500;
/** The messages before it that the Decisions API reads with it. */
const EARLIER_MESSAGES = 10;
/** A message waiting this long has lost its jobs. */
const STUCK_AFTER_MS = 60_000;
const BATCH = 100;

const checkValidator = v.union(
	v.literal("regex"),
	v.literal("moderation"),
	v.literal("decisions")
);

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

/** Each check reports as it lands; one that lands after a decision is only recorded. */
export const run = internalAction({
	args: { itemId: v.id("chat_items") },
	handler: async (ctx, { itemId }) => {
		const input: Input | null = await ctx.runQuery(
			internal.chat.moderation.check.inputOf,
			{ itemId }
		);
		if (!input) {
			return null;
		}
		const { text } = input.message;
		const { report } = internal.chat.moderation.check;
		await Promise.all([
			ctx.runMutation(report, {
				...contactFindings(text),
				check: "regex",
				itemId,
			}),
			requestModeration(text).then((answer) =>
				ctx.runMutation(report, {
					...moderationFindings(answer),
					check: "moderation",
					itemId,
				})
			),
			askPredicates(input, QUESTIONS).then((answer) =>
				ctx.runMutation(report, {
					...decisionsFindings(answer),
					check: "decisions",
					itemId,
				})
			),
		]);
		return null;
	},
	returns: v.null(),
});

const saidValidator = v.object({ from: v.string(), text: v.string() });
interface Input {
	earlier: { from: string; text: string }[];
	message: { from: string; text: string };
}

/**
 * A seeker goes by their camper tag, which is the name they are shown under. A Xolacer is
 * shown under a name they chose, maybe their own, so it stays here.
 */
const forOpenAI = ({ by, text }: Said) => ({
	from: by.role === "seeker" ? by.nameShown : "Xolacer",
	text,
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
	returns: v.union(
		v.null(),
		v.object({ earlier: v.array(saidValidator), message: saidValidator })
	),
});

/** Lets a message through that no check decided on, and says so. */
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
}

/** Runs when the time is up. Does nothing to a message already decided on. */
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

/** One check's result: it blocks, or it is the last one in and lets the message through. */
export const report = internalMutation({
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
			(await everyCheckIn(ctx, itemId, check)) &&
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
		return null;
	},
	returns: v.null(),
});
