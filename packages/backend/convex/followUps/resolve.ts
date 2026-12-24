import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { endExperiment } from "../kits/experimentCard";
import { countAnswer } from "../kits/stats";
import { isFollowUpPoolable } from "../lib/poolability";
import { answerCredit } from "../memory/toolOutcomes";
import { captureResolved } from "../outreach/analytics";
import { collapseCard } from "../outreach/telegram/checkIn";
import { type AnchorAnswer, answersTaken } from "./anchors";
import { sessionOfCard } from "./cardSession";
import { anchorVersion } from "./eventVersion";
import { heldAnchorWithItem } from "./rewrite";

export const REFLECTION_MAX_LENGTH = 2000;

// Card responses a client may send (chip tap or backdrop dismiss).
export const userResponseValidator = v.union(
	v.literal("lighter"),
	v.literal("still_here"),
	v.literal("heavier"),
	v.literal("processed"),
	v.literal("vent"),
	v.literal("dismissed")
);

// The heavier menu's choices (the app's heavier step).
export const heavierChoiceValidator = v.union(
	v.literal("crisis_resources"),
	v.literal("music"),
	v.literal("support_audio"),
	v.literal("library")
);

export interface ResponseDetails {
	heavierChoice?: Infer<typeof heavierChoiceValidator>;
	reflectionText?: string;
	shareRequested: boolean;
}

export type ResolveSource = "app" | "telegram";

const OPEN_STATUSES = new Set<Doc<"follow_up_cards">["status"]>([
	"pending",
	"ready",
	"shown",
]);

/** What `resolveCardCore` did with an answer: only `accepted` saved it. */
export const resolveOutcomeValidator = v.union(
	v.literal("accepted"),
	v.literal("already_resolved"),
	v.literal("closed"),
	v.literal("not_found")
);
export type ResolveOutcome = Infer<typeof resolveOutcomeValidator>;

export async function resolveCardCore(
	ctx: MutationCtx,
	args: {
		anchorAnswer?: AnchorAnswer;
		cardId: Id<"follow_up_cards">;
		/** A moment's decline closing its card: its event says so. */
		declined?: boolean;
		details?: ResponseDetails;
		onlyOpen?: boolean;
		profileId: Id<"emotional_profiles">;
		response?: Infer<typeof userResponseValidator>;
		source: ResolveSource;
	}
): Promise<ResolveOutcome> {
	const card = await ctx.db.get("follow_up_cards", args.cardId);
	if (!card || card.emotionalProfileId !== args.profileId) {
		return "not_found";
	}
	// Moved, its day's check-in is over and the new day asks afresh (#1249):
	// a build that kept it on screen gets the outcome it knows, and nothing
	// is kept or stamped.
	if (card.movedAt !== undefined) {
		return "closed";
	}

	if (args.response) {
		if (card.status === "resolved") {
			return "already_resolved";
		}
		const onlyOpen = args.onlyOpen ?? args.source !== "app";
		if (onlyOpen && !OPEN_STATUSES.has(card.status)) {
			return "closed";
		}
	}

	if (args.details) {
		await writeDetails(ctx, card, args.details);
	}

	if (args.response) {
		const { anchor, item } = await heldAnchorWithItem(ctx, card, Date.now());
		const taken =
			anchor.kind === "mirror" ? anchor.answers : answersTaken(card);
		const offered = taken.find((a) => a.answer === args.anchorAnswer);
		const anchorAnswer = offered?.response ? offered.answer : undefined;
		const response = offered?.response ?? args.response;
		const resolvedAt = Date.now();
		await ctx.db.patch("follow_up_cards", card._id, {
			anchorAnswer,
			resolvedAt,
			status: "resolved",
			userResponse: response,
		});
		await collapseCard(ctx, card._id);
		await captureResolved(ctx, card, args.source, {
			anchorAnswer,
			anchorKind: anchor.kind,
			declined: args.declined,
			response,
			tool: item,
		});
		await endExperiment(
			ctx,
			card,
			response === "dismissed"
				? { how: "dismissed" }
				: { answer: anchorAnswer, how: "answered" }
		);
		await afterAnswer(ctx, card, {
			anchorAnswer,
			anchorKind: anchor.kind,
			item,
			resolvedAt,
			response,
		});
	}
	return "accepted";
}

/**
 * What an answer sets going: patterns, an event's answer kept on its item
 * (`askedBefore`/`askedAfter`), the tool's credit, and a kit item's place in its
 * kit's numbers (`kits/stats.ts`, #1254).
 */
async function afterAnswer(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">,
	answer: {
		anchorAnswer: AnchorAnswer | undefined;
		anchorKind: Awaited<
			ReturnType<typeof heldAnchorWithItem>
		>["anchor"]["kind"];
		item: Awaited<ReturnType<typeof heldAnchorWithItem>>["item"];
		resolvedAt: number;
		response: Infer<typeof userResponseValidator>;
	}
): Promise<void> {
	await ctx.scheduler.runAfter(0, internal.compounding.stretches.evaluate, {
		profileId: card.emotionalProfileId,
	});
	if (answer.anchorKind === "tool" && answer.item && answer.anchorAnswer) {
		await countAnswer(ctx, answer.item, answer.anchorAnswer);
	}
	if (answer.anchorKind === "event" && answer.anchorAnswer) {
		await ctx.scheduler.runAfter(0, internal.memory.eventAsked.markAsked, {
			cardId: card._id,
			version: await anchorVersion(ctx, card, answer.resolvedAt),
		});
	}
	if (
		answerCredit({
			anchorAnswer: answer.anchorAnswer,
			anchorKind: answer.anchorKind,
			checkInKind: card.checkInKind,
			origin: card.origin,
			userResponse: answer.response,
		})
	) {
		await ctx.scheduler.runAfter(0, internal.memory.tools.creditAnswer, {
			cardId: card._id,
		});
	}
}

async function writeDetails(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">,
	details: ResponseDetails
): Promise<void> {
	const text = details.reflectionText?.trim() || undefined;
	if (text && text.length > REFLECTION_MAX_LENGTH) {
		throw new ConvexError({
			code: "reflection_too_long",
			message: `Reflection exceeds ${REFLECTION_MAX_LENGTH} characters`,
		});
	}

	const fields = {
		heavierChoice: details.heavierChoice,
		reflectionText: text,
		shareRequested: details.shareRequested,
		updatedAt: Date.now(),
	};
	const existing = await ctx.db
		.query("follow_up_responses")
		.withIndex("by_card", (q) => q.eq("cardId", card._id))
		.first();
	let responseId = existing?._id;
	if (responseId) {
		await ctx.db.patch("follow_up_responses", responseId, fields);
	} else {
		responseId = await ctx.db.insert("follow_up_responses", {
			...fields,
			cardId: card._id,
			createdAt: fields.updatedAt,
			emotionalProfileId: card.emotionalProfileId,
		});
	}

	// A peer reflection is distilled from its session's understanding: a card
	// without a session shares nothing.
	const session = await sessionOfCard(ctx, card);
	if (
		session &&
		!existing?.shareScheduledAt &&
		isFollowUpPoolable({
			escalationDerived: card.escalationDerived,
			reflectionText: text,
			safeguardLevel: session.safeguardLevel,
			shareRequested: details.shareRequested,
			tier: card.tier,
		})
	) {
		await ctx.db.patch("follow_up_responses", responseId, {
			shareScheduledAt: Date.now(),
		});
		await ctx.scheduler.runAfter(0, internal.jobs.followUpShare.share, {
			responseId,
		});
	}
}
