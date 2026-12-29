import { type Infer, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
} from "../../_generated/server";
import { blockedOnStream } from "../../xolacers/read";
import {
	blockChecked,
	type Checked,
	type CheckedKey,
	checkedBy,
	releaseChecked,
	waitingSince,
} from "../core/checked";
import { messageInContext } from "../core/delivery";
import { statusOf } from "../core/lifecycle";
import { blockReasonValidator, type NotSentReason } from "../validators";
import { checksOf, FAIL_OPEN_AFTER_MS } from "./ask";
import { contactIn } from "./contact";
import { startHelp } from "./crisis";
import { evidenceValidator, forOpenAI } from "./evidence";
import { actOnLate } from "./late";
import { startRecheck } from "./recheck";
import { sanctionOn } from "./restrictions";
import { doubtIn, hearsContact } from "./rules";
import { checkedFields, checkValidator, findingsFields } from "./validators";
import {
	CHECKS,
	everyCheckAnswered,
	recordVerdict,
	verdictsOf,
} from "./verdicts";

/** The check before delivery (`docs/plan/chat-v1.md` §3.2, ADR 0017). */

/** The messages before it that the Decisions API reads with it. */
const EARLIER_MESSAGES = 10;
/** Anything waiting this long has lost its jobs. */
const STUCK_AFTER_MS = 60_000;
const BATCH = 100;

/** Starts the check of a pending message or edit, and the clock it runs against. */
export async function startCheck(
	ctx: MutationCtx,
	key: CheckedKey
): Promise<void> {
	await ctx.scheduler.runAfter(0, internal.chat.moderation.check.run, {
		...key,
	});
	await ctx.scheduler.runAfter(
		FAIL_OPEN_AFTER_MS,
		internal.chat.moderation.check.failOpen,
		{ ...key }
	);
}

/** Each check settles as it lands. One that lands after a release can still take it back (`late.ts`). */
export const run = internalAction({
	args: {
		/** Only these: a recheck's (`recheck.ts`). */
		checks: v.optional(v.array(checkValidator)),
		...checkedFields,
	},
	handler: async (ctx, { checks, ...key }) => {
		const input: Infer<typeof evidenceValidator> | null = await ctx.runQuery(
			internal.chat.moderation.check.inputOf,
			key
		);
		if (!input) {
			return null;
		}
		const ask = checksOf(input);
		await Promise.all(
			(checks ?? CHECKS).map(async (check) => {
				await ctx.runMutation(internal.chat.moderation.check.settle, {
					...(await ask[check]()),
					...key,
					check,
				});
			})
		);
		return null;
	},
	returns: v.null(),
});

/** What the checks read. Null once the words are gone. */
export const inputOf = internalQuery({
	args: checkedFields,
	handler: async (ctx, key) => {
		const checked = await checkedBy(ctx, key);
		const found =
			checked &&
			checked.text !== null &&
			(await messageInContext(
				ctx,
				checked.item,
				checked.text,
				EARLIER_MESSAGES
			));
		return found
			? {
					earlier: found.earlier.map(forOpenAI),
					message: forOpenAI(found.message),
				}
			: null;
	},
	returns: v.union(v.null(), evidenceValidator),
});

/**
 * What keeps back words nothing has decided on: only that they share contact details, or may.
 * Once the Decisions API has landed without blocking a mention of Instagram, it has cleared it
 * (`decisionsFindings`).
 */
async function contactReason(
	ctx: MutationCtx,
	{ key, text }: Checked
): Promise<NotSentReason | null> {
	const contact = contactIn(text ?? "");
	if (contact !== "unclear") {
		return contact === "sure" ? "contact_details" : null;
	}
	const verdicts = await verdictsOf(ctx, key);
	return verdicts.some(({ source }) => source === "decisions")
		? null
		: "contact_unchecked";
}

/** Lets the words through. False when nothing goes out here any more, or it was decided on first. */
async function release(ctx: MutationCtx, checked: Checked): Promise<boolean> {
	const { authorProfileId, conversationId } = checked.item;
	const now = Date.now();
	// The core refuses a chat that ended there, and can't tell of this one.
	if (await blockedOnStream(ctx, conversationId)) {
		await blockChecked(ctx, checked, "ended");
		return false;
	}
	// Nor of who Xolace has stopped since. That it ended says enough, where it did.
	const sanction =
		authorProfileId &&
		(await statusOf(ctx, conversationId)) !== "closed" &&
		(await sanctionOn(ctx, authorProfileId, now));
	if (sanction) {
		await blockChecked(
			ctx,
			checked,
			sanction.kind === "ban" ? "banned" : "restricted"
		);
		return false;
	}
	const isReleased = await releaseChecked(ctx, checked, now);
	// An edit tells nobody.
	if (isReleased && !checked.key.editId) {
		await ctx.scheduler.runAfter(0, internal.chat.push.message, {
			itemId: checked.item._id,
		});
	}
	return isReleased;
}

/**
 * Decides on what no check did, says so, and has it checked again: it goes out while the chat is
 * open, unless it may share contact details. For one already decided on, only sees to its help.
 */
async function decideWithoutChecks(
	ctx: MutationCtx,
	key: CheckedKey,
	source: "fallback" | "backstop"
) {
	const checked = await checkedBy(ctx, key);
	if (!checked) {
		return;
	}
	if (checked.state === "pending") {
		const reason = await contactReason(ctx, checked);
		let decision: Doc<"moderation_verdicts">["decision"] = "none";
		if (reason) {
			await blockChecked(ctx, checked, reason);
			decision = "block";
		} else if (await release(ctx, checked)) {
			decision = "release";
		}
		await recordVerdict(ctx, checked, {
			categories: reason ? ["contact_details"] : [],
			decision,
			scores: {},
			source,
		});
	}
	// Blocked for its contact details, it may still hold a crisis nothing has heard.
	await startHelp(ctx, checked);
	await startRecheck(ctx, key);
}

/** Runs when the time is up. What was already decided on stays as it is. */
export const failOpen = internalMutation({
	args: checkedFields,
	handler: async (ctx, key) => {
		await decideWithoutChecks(ctx, key, "fallback");
		return null;
	},
	returns: v.null(),
});

/** The cron's: decides on what is still waiting because its jobs never ran. */
export const releaseStuck = internalMutation({
	args: {},
	handler: async (ctx) => {
		const stuck = await waitingSince(ctx, Date.now() - STUCK_AFTER_MS, BATCH);
		for (const key of stuck) {
			await decideWithoutChecks(ctx, key, "backstop");
		}
		if (stuck.length >= BATCH) {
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
 * One check's result: it blocks, or it is the last of three full answers and lets the words
 * through. One that failed, or left a question open, leaves that to the fallback.
 */
export const settle = internalMutation({
	args: {
		...findingsFields,
		...checkedFields,
		check: checkValidator,
		reason: v.optional(blockReasonValidator),
	},
	handler: async (ctx, { check, editId, itemId, reason, ...findings }) => {
		const checked = await checkedBy(ctx, { editId, itemId });
		if (!checked) {
			return null;
		}
		const { scores } = findings;
		const isDecisions = check === "decisions";
		const isOnlyFeared =
			isDecisions && reason === "contact_details" && !hearsContact(scores);
		let decision: Doc<"moderation_verdicts">["decision"] = "none";
		if (reason) {
			const told = isOnlyFeared ? "contact_unchecked" : reason;
			if (await blockChecked(ctx, checked, told)) {
				decision = "block";
			}
		} else if (
			!findings.failed &&
			(await everyCheckAnswered(ctx, checked.key, check)) &&
			(await release(ctx, checked))
		) {
			decision = "release";
		}
		const isLate = checked.state === "released";
		if (isLate) {
			await actOnLate(ctx, checked, {
				doubt: isDecisions ? doubtIn(scores) : undefined,
				reason: isOnlyFeared ? undefined : reason,
			});
		}
		await recordVerdict(ctx, checked, {
			...findings,
			decision,
			late: isLate || undefined,
			source: check,
		});
		await startHelp(ctx, checked);
		return null;
	},
	returns: v.null(),
});
