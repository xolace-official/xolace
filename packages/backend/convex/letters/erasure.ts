import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { clerkUserIdOf } from "../jobs/clerkUserDeletion";
import { letterProfileOf } from "./profiles";
import { ERASE_BATCH as BATCH } from "./rules";

type ProfileId = Id<"emotional_profiles">;

export function auditClerkIdOf(user: Doc<"users"> | null): string | undefined {
	return (user && clerkUserIdOf(user.tokenIdentifier)) ?? undefined;
}

export async function deleteLetter(
	ctx: MutationCtx,
	letterId: Id<"letters">
): Promise<void> {
	for (const review of await ctx.db
		.query("letter_reviews")
		.withIndex("by_letter", (q) => q.eq("letterId", letterId))
		.take(BATCH)) {
		await ctx.db.delete("letter_reviews", review._id);
	}
	await ctx.db.delete("letters", letterId);
}

async function openReviewsOf(
	ctx: MutationCtx,
	letterId: Id<"letters">
): Promise<Doc<"letter_reviews">[]> {
	const reviews = await ctx.db
		.query("letter_reviews")
		.withIndex("by_letter", (q) => q.eq("letterId", letterId))
		.take(BATCH);
	return reviews.filter((review) => review.state === "open");
}

async function hasOpenReview(
	ctx: MutationCtx,
	letterId: Id<"letters">
): Promise<boolean> {
	return (await openReviewsOf(ctx, letterId)).length > 0;
}

async function dismissForDeletion(
	ctx: MutationCtx,
	review: Doc<"letter_reviews">,
	now: number
): Promise<void> {
	await ctx.db.patch("letter_reviews", review._id, {
		decidedAt: now,
		senderProfileId: undefined,
		state: "dismissed",
	});
}

type SenderRelease = "deletion" | "wipe" | "retention";

export async function releaseAsSender(
	ctx: MutationCtx,
	letter: Doc<"letters">,
	how: SenderRelease
): Promise<void> {
	const open = await openReviewsOf(ctx, letter._id);
	const now = Date.now();
	for (const review of open) {
		if (how === "deletion") {
			await dismissForDeletion(ctx, review, now);
		} else if (letter.senderProfileId) {
			await ctx.db.patch("letter_reviews", review._id, {
				senderProfileId: letter.senderProfileId,
			});
		}
	}
	const recipientKeeps =
		letter.status === "received" &&
		letter.recipientProfileId !== undefined &&
		letter.reportedAt === undefined;
	if (recipientKeeps || open.length > 0) {
		await ctx.db.patch("letters", letter._id, {
			senderProfileId: undefined,
			...(how !== "deletion" &&
				recipientKeeps && { wipedSenderProfileId: letter.senderProfileId }),
		});
		return;
	}
	await deleteLetter(ctx, letter._id);
}

export async function releaseAsRecipient(
	ctx: MutationCtx,
	letter: Doc<"letters">
): Promise<void> {
	if (
		letter.senderProfileId === undefined &&
		!(await hasOpenReview(ctx, letter._id))
	) {
		await deleteLetter(ctx, letter._id);
		return;
	}
	await ctx.db.patch("letters", letter._id, {
		hiddenAt: undefined,
		recipientProfileId: undefined,
	});
}

export async function drainSent(
	ctx: MutationCtx,
	profileId: ProfileId,
	how: SenderRelease,
	before?: number
): Promise<boolean> {
	const letters = await ctx.db
		.query("letters")
		.withIndex("by_sender_created", (q) =>
			q
				.eq("senderProfileId", profileId)
				.lt("createdAt", before ?? Number.POSITIVE_INFINITY)
		)
		.take(BATCH);
	for (const letter of letters) {
		await releaseAsSender(ctx, letter, how);
	}
	return letters.length === BATCH;
}

export async function drainReceived(
	ctx: MutationCtx,
	profileId: ProfileId,
	before = Number.POSITIVE_INFINITY
): Promise<boolean> {
	const letters = await ctx.db
		.query("letters")
		.withIndex("by_recipient_received", (q) =>
			q.eq("recipientProfileId", profileId).lt("receivedAt", before)
		)
		.take(BATCH);
	for (const letter of letters) {
		await releaseAsRecipient(ctx, letter);
	}
	return letters.length === BATCH;
}

async function drainReports(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	const reviews = await ctx.db
		.query("letter_reviews")
		.withIndex("by_reporter", (q) => q.eq("reporterProfileId", profileId))
		.take(BATCH);
	for (const review of reviews) {
		await ctx.db.patch("letter_reviews", review._id, {
			reporterProfileId: undefined,
		});
	}
	return reviews.length === BATCH;
}

async function drainReviewsOfSender(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	const reviews = await ctx.db
		.query("letter_reviews")
		.withIndex("by_sender", (q) => q.eq("senderProfileId", profileId))
		.take(BATCH);
	const now = Date.now();
	for (const review of reviews) {
		if (review.state === "open") {
			await dismissForDeletion(ctx, review, now);
		} else {
			await ctx.db.patch("letter_reviews", review._id, {
				senderProfileId: undefined,
			});
		}
	}
	return reviews.length === BATCH;
}

async function drainWipedLinks(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	const letters = await ctx.db
		.query("letters")
		.withIndex("by_wiped_sender", (q) =>
			q.eq("wipedSenderProfileId", profileId)
		)
		.take(BATCH);
	for (const letter of letters) {
		await ctx.db.patch("letters", letter._id, {
			wipedSenderProfileId: undefined,
		});
	}
	return letters.length === BATCH;
}

async function drainViewAudit(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	const user = await ctx.db
		.query("users")
		.withIndex("by_emotional_profile", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.unique();
	const clerkId = auditClerkIdOf(user);
	if (!clerkId) {
		return false;
	}
	const rows = await ctx.db
		.query("admin_audit_log")
		.withIndex("by_action_target", (q) =>
			q.eq("action", "letter_viewed").eq("targetClerkUserId", clerkId)
		)
		.take(BATCH);
	for (const row of rows) {
		await ctx.db.patch("admin_audit_log", row._id, {
			targetClerkUserId: undefined,
		});
	}
	return rows.length === BATCH;
}

async function drainOwnBlocks(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	const blocks = await ctx.db
		.query("letter_blocks")
		.withIndex("by_pair", (q) => q.eq("recipientProfileId", profileId))
		.take(BATCH);
	for (const block of blocks) {
		await ctx.db.delete("letter_blocks", block._id);
	}
	return blocks.length === BATCH;
}

async function drainBlocksOfThem(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	const blocks = await ctx.db
		.query("letter_blocks")
		.withIndex("by_sender", (q) => q.eq("senderProfileId", profileId))
		.take(BATCH);
	for (const block of blocks) {
		await ctx.db.delete("letter_blocks", block._id);
	}
	return blocks.length === BATCH;
}

async function drainStrikes(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	const strikes = await ctx.db
		.query("letter_strikes")
		.withIndex("by_sender_at", (q) => q.eq("senderProfileId", profileId))
		.take(BATCH);
	for (const strike of strikes) {
		await ctx.db.delete("letter_strikes", strike._id);
	}
	return strikes.length === BATCH;
}

async function drainAll(
	drains: readonly (() => Promise<boolean>)[]
): Promise<boolean> {
	let more = false;
	for (const drain of drains) {
		if (await drain()) {
			more = true;
		}
	}
	return more;
}

export async function drainLettersForDeletion(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	const more = await drainAll([
		() => drainSent(ctx, profileId, "deletion"),
		() => drainWipedLinks(ctx, profileId),
		() => drainReviewsOfSender(ctx, profileId),
		() => drainReceived(ctx, profileId),
		() => drainReports(ctx, profileId),
		() => drainOwnBlocks(ctx, profileId),
		() => drainBlocksOfThem(ctx, profileId),
		() => drainStrikes(ctx, profileId),
		() => drainViewAudit(ctx, profileId),
	]);
	if (more) {
		return true;
	}
	const row = await letterProfileOf(ctx, profileId);
	if (row) {
		await ctx.db.delete("letter_profiles", row._id);
	}
	return false;
}

export async function wipeLetters(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	const more = await drainAll([
		() => drainSent(ctx, profileId, "wipe"),
		() => drainReceived(ctx, profileId),
		() => drainReports(ctx, profileId),
	]);
	if (more) {
		return true;
	}
	const row = await letterProfileOf(ctx, profileId);
	if (row) {
		await ctx.db.patch("letter_profiles", row._id, {
			aim: undefined,
			band: undefined,
			metadataAt: undefined,
			pool: "out",
			poolCheckAt: undefined,
			unopenedLetterId: undefined,
		});
	}
	return false;
}
