import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { captureLetterEvent, waitBucketOf } from "./analytics";
import { awayUntil, mayReceive, refreshPool } from "./pool";
import { letterProfileOf } from "./profiles";
import {
	AIM_WINDOW_MS,
	CANDIDATES_TRIED_MAX,
	PLACE_BUDGET_RESERVE,
	REFRESH_BUDGET,
	recipientPushDelay,
} from "./rules";

const BANDS = ["heavier", "lighter"] as const;

export type PlaceResult =
	| "placed"
	| { none: true; aimOnly: boolean; anyone: boolean }
	| "paused"
	| "gone";

async function turnedAway(
	ctx: MutationCtx,
	candidate: Doc<"letter_profiles">,
	senderProfileId: Id<"emotional_profiles">,
	now: number
): Promise<"pair" | "person" | null> {
	const recipientProfileId = candidate.emotionalProfileId;
	if (recipientProfileId === senderProfileId) {
		return "pair";
	}
	const block = await ctx.db
		.query("letter_blocks")
		.withIndex("by_pair", (q) =>
			q
				.eq("recipientProfileId", recipientProfileId)
				.eq("senderProfileId", senderProfileId)
		)
		.first();
	if (block) {
		return "pair";
	}
	if (!(await mayReceive(ctx, candidate))) {
		return "person";
	}
	return (await awayUntil(ctx, recipientProfileId, now)) === null
		? null
		: "person";
}

function readyCandidates(
	ctx: MutationCtx,
	letter: Doc<"letters">,
	band: (typeof BANDS)[number],
	inAimWindow: boolean
) {
	const { aim } = letter;
	if (aim && inAimWindow) {
		return ctx.db
			.query("letter_profiles")
			.withIndex("by_pool_aim", (q) =>
				q
					.eq("pool", "ready")
					.eq("language", letter.language)
					.eq("aim", aim)
					.eq("band", band)
			);
	}
	return ctx.db
		.query("letter_profiles")
		.withIndex("by_pool_band", (q) =>
			q.eq("pool", "ready").eq("language", letter.language).eq("band", band)
		);
}

async function give(
	ctx: MutationCtx,
	letter: Doc<"letters">,
	recipient: Doc<"letter_profiles">,
	senderProfileId: Id<"emotional_profiles">,
	now: number
): Promise<void> {
	await ctx.db.patch("letters", letter._id, {
		receivedAt: now,
		recipientProfileId: recipient.emotionalProfileId,
		status: "received",
	});
	await ctx.db.patch("letter_profiles", recipient._id, {
		lastReceivedAt: now,
		pool: "out",
		poolCheckAt: undefined,
		tiebreak: Math.random(),
		unopenedLetterId: letter._id,
	});
	await ctx.scheduler.runAfter(
		recipientPushDelay(),
		internal.letters.push.send,
		{
			letterId: letter._id,
			to: recipient.emotionalProfileId,
			type: "letter_for_you",
		}
	);
	await ctx.scheduler.runAfter(0, internal.letters.push.send, {
		letterId: letter._id,
		to: senderProfileId,
		type: "letter_received",
	});
	await captureLetterEvent(ctx, senderProfileId, {
		event: "letter_placed",
		properties: { waitBucket: waitBucketOf(now - (letter.checkedAt ?? now)) },
	});
}

async function nearBudget(
	ctx: MutationCtx,
	refreshes: number
): Promise<boolean> {
	const metrics = await ctx.meta.getTransactionMetrics();
	return (
		metrics.databaseQueries.remaining <=
			PLACE_BUDGET_RESERVE.queries + refreshes * REFRESH_BUDGET.queries ||
		metrics.documentsRead.remaining <=
			PLACE_BUDGET_RESERVE.documentsRead +
				refreshes * REFRESH_BUDGET.documentsRead
	);
}

export async function placeLetter(
	ctx: MutationCtx,
	letterId: Id<"letters">,
	now: number
): Promise<PlaceResult> {
	const letter = await ctx.db.get("letters", letterId);
	const senderProfileId = letter?.senderProfileId;
	if (
		!(letter && senderProfileId) ||
		letter.status !== "waiting" ||
		letter.checkedAt === undefined
	) {
		return "gone";
	}
	const sender = await letterProfileOf(ctx, senderProfileId);
	if ((sender?.pausedUntil ?? 0) > now) {
		return "paused";
	}

	const inAimWindow = now < letter.checkedAt + AIM_WINDOW_MS;
	const away: Id<"emotional_profiles">[] = [];
	let chosen: Doc<"letter_profiles"> | null = null;
	let anyone = true;
	for (const band of BANDS) {
		let tried = 0;
		for await (const candidate of readyCandidates(
			ctx,
			letter,
			band,
			inAimWindow
		)) {
			if (
				tried >= CANDIDATES_TRIED_MAX ||
				(await nearBudget(ctx, away.length + 1))
			) {
				anyone = false;
				break;
			}
			const why = await turnedAway(ctx, candidate, senderProfileId, now);
			if (why === null) {
				chosen = candidate;
				break;
			}
			if (why === "person") {
				away.push(candidate.emotionalProfileId);
			} else {
				anyone = false;
			}
			tried += 1;
		}
		if (chosen) {
			break;
		}
	}
	for (const id of away) {
		await refreshPool(ctx, id, now);
	}
	if (chosen) {
		await give(ctx, letter, chosen, senderProfileId, now);
		return "placed";
	}
	return { aimOnly: Boolean(letter.aim && inAimWindow), anyone, none: true };
}

export const place = internalMutation({
	args: { letterId: v.id("letters") },
	handler: async (ctx, args) => {
		const result = await placeLetter(ctx, args.letterId, Date.now());
		return result === "placed";
	},
	returns: v.boolean(),
});
