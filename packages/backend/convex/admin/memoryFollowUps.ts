import { type Infer, v } from "convex/values";
import {
	anchorAnswerValidator,
	anchorKindValidator,
} from "../followUps/anchors";
import { userResponseValidator } from "../followUps/resolve";
import type { AdminFollowUp, AdminItem } from "../memory/gate";
import { touchesCare } from "../memory/itemPolicy";
import {
	memoryItemOriginValidator,
	memoryItemTypeValidator,
} from "../memory/itemValidators";
import { isKitTool } from "../memory/kitTools";
import { creditedAnswerValidator } from "../memory/toolOutcomes";

const namedItemValidator = v.union(
	v.null(),
	/** A kit's tool, a follow-up credited: admin never names it or its kit. */
	v.object({ kit: v.literal(true) }),
	v.object({
		id: v.id("memory_items"),
		inReach: v.boolean(),
		latest: v.boolean(),
		origin: memoryItemOriginValidator,
		text: v.string(),
		type: memoryItemTypeValidator,
		version: v.number(),
	})
);
type NamedItem = Infer<typeof namedItemValidator>;

const outcomeValidator = v.object({
	answer: creditedAnswerValidator,
	at: v.number(),
	id: v.id("memory_outcome_events"),
	replaced: v.optional(
		v.object({ item: namedItemValidator, spentStart: v.boolean() })
	),
	spentStartOf: v.optional(v.id("follow_up_cards")),
	tool: namedItemValidator,
	weightAfter: v.number(),
	weightBefore: v.optional(v.number()),
});

const stampedValidator = v.object({ at: v.number(), item: namedItemValidator });

export const followUpValidator = v.object({
	anchor: v.object({
		date: v.optional(v.string()),
		item: namedItemValidator,
		itemStored: v.boolean(),
		kind: v.optional(anchorKindValidator),
		questions: v.union(
			v.null(),
			v.object({ after: v.optional(v.string()), before: v.string() })
		),
		touchesCare: v.boolean(),
	}),
	anchorAnswer: v.optional(anchorAnswerValidator),
	createdAt: v.number(),
	escalationDerived: v.boolean(),
	id: v.id("follow_up_cards"),
	outcomes: v.array(outcomeValidator),
	picked: v.optional(stampedValidator),
	resolvedAt: v.optional(v.number()),
	response: v.optional(userResponseValidator),
	// Absent on a card opened without a session.
	sessionId: v.optional(v.id("sessions")),
	started: v.optional(
		v.object({
			at: v.number(),
			creditedAt: v.optional(v.number()),
			item: namedItemValidator,
		})
	),
	status: v.union(
		v.literal("pending"),
		v.literal("ready"),
		v.literal("shown"),
		v.literal("resolved"),
		v.literal("expired"),
		v.literal("superseded")
	),
	tier: v.union(v.literal("elevated"), v.literal("standard")),
	undone: v.optional(stampedValidator),
});
type FollowUpEntry = Infer<typeof followUpValidator>;

function named(entry: AdminItem | null): NamedItem {
	if (!entry) {
		return null;
	}
	if (isKitTool(entry.item)) {
		return { kit: true };
	}
	return {
		id: entry.item._id,
		inReach: entry.inReach,
		latest: entry.item.latest,
		origin: entry.item.origin,
		text: entry.item.text,
		type: entry.item.type,
		version: entry.item.version,
	};
}

function anchorTouchesCare({ anchorItem, questions }: AdminFollowUp): boolean {
	const item = anchorItem?.item;
	return touchesCare([
		questions?.before,
		questions?.after,
		item?.text,
		item?.quote,
		item?.event?.name,
		item?.tool?.name,
	]);
}

function outcomesOf(f: AdminFollowUp): FollowUpEntry["outcomes"] {
	return f.outcomes.map(({ event, replaced, tool }) => ({
		answer: event.answer,
		at: event.createdAt,
		id: event._id,
		tool: named(tool),
		weightAfter: event.importance,
		...(event.replaced && {
			replaced: {
				item: named(replaced),
				spentStart: event.replaced.startedCardId !== undefined,
			},
		}),
		...(event.startedCardId !== undefined && {
			spentStartOf: event.startedCardId,
		}),
		...(event.weightBefore !== undefined && {
			weightBefore: event.weightBefore,
		}),
	}));
}

export function asFollowUp(f: AdminFollowUp): FollowUpEntry {
	const { card } = f;
	if (card.tier === "acute") {
		throw new Error("the admin memory view shows no acute follow-up");
	}
	return {
		anchor: {
			item: named(f.anchorItem),
			itemStored: card.anchorItemId !== undefined,
			questions: f.questions,
			touchesCare: anchorTouchesCare(f),
			...(card.anchorDate !== undefined && { date: card.anchorDate }),
			...(card.anchorKind !== undefined && { kind: card.anchorKind }),
		},
		createdAt: card.createdAt,
		escalationDerived: card.escalationDerived,
		id: card._id,
		outcomes: outcomesOf(f),
		status: card.status,
		tier: card.tier,
		...(card.anchorAnswer !== undefined && {
			anchorAnswer: card.anchorAnswer,
		}),
		...(card.helpedPick && {
			picked: { at: card.helpedPick.at, item: named(f.picked) },
		}),
		...(card.resolvedAt !== undefined && { resolvedAt: card.resolvedAt }),
		...(card.sessionId !== undefined && { sessionId: card.sessionId }),
		...(card.userResponse !== undefined && { response: card.userResponse }),
		...(card.toolStarted && {
			started: {
				at: card.toolStarted.at,
				item: named(f.started),
				...(card.toolStarted.creditedAt !== undefined && {
					creditedAt: card.toolStarted.creditedAt,
				}),
			},
		}),
		...(card.helpedPickUndone && {
			undone: { at: card.helpedPickUndone.at, item: named(f.undone) },
		}),
	};
}
