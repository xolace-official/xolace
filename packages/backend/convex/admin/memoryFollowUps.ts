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
import { creditedAnswerValidator } from "../memory/toolOutcomes";

/**
 * The admin memory view's follow-ups (#1114): why a tool rose or faded.
 * Each follow-up shows what it asked about (its anchor kind, the anchored
 * item and its questions), the answer they gave, the tools What helped?
 * and I'll do it named, and the outcome event its answer recorded, with the
 * tool's weight before and after. Read through the gate's admin reader
 * (`adminMemory`), so an item forgotten or purged since shows as gone,
 * without its words or the questions that named it.
 *
 * The newest 50 cards (`ADMIN_FOLLOW_UPS` in memory/gate.ts,
 * `followUpsCapped` past that), never an acute card, one on an unkept
 * session or one memory may not recite (`recitable`: a crisis, a Talk at
 * elevated, from before memory was last turned on), and never `cardText`
 * (from the mirror). The pick undone comes from `helpedPickUndone`, kept on
 * the card since #1114 because `takeBack` (memory/tools.ts) deletes the
 * outcome event. Up to 5 outcome events a card (`OUTCOMES_PER_CARD`), with
 * no `weightBefore` before #1109. An anchor that `touchesCare` still shows
 * its questions here, marked, because staff see the item's text anyway;
 * push and Telegram withhold it.
 */

/** An item a follow-up names, as memory keeps it; null when it no longer does. */
const namedItemValidator = v.union(
	v.null(),
	v.object({
		id: v.id("memory_items"),
		/** Whether a reader holds it now. */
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
	/** How the answer read, as it moved the tool. */
	answer: creditedAnswerValidator,
	at: v.number(),
	id: v.id("memory_outcome_events"),
	/**
	 * The guess a What helped? pick's credit replaced (#1109): the tool, and
	 * whether it had spent an earlier follow-up's I'll do it.
	 */
	replaced: v.optional(
		v.object({ item: namedItemValidator, spentStart: v.boolean() })
	),
	/** The earlier follow-up whose I'll do it this credit spent (#1108). */
	spentStartOf: v.optional(v.id("follow_up_cards")),
	/** The tool credited: the version newest then. */
	tool: namedItemValidator,
	/** The tool's weight after this answer. */
	weightAfter: v.number(),
	/** Before it; absent on events from before #1109. */
	weightBefore: v.optional(v.number()),
});

/** A tool a follow-up named, and when. */
const stampedValidator = v.object({ at: v.number(), item: namedItemValidator });

export const followUpValidator = v.object({
	anchor: v.object({
		/** An event anchor's day (#1107), "YYYY-MM-DD" where they are. */
		date: v.optional(v.string()),
		/** The anchored item, null when none is stored or memory no longer keeps it. */
		item: namedItemValidator,
		/** An item id is stored: null `item` then means forgotten or purged. */
		itemStored: v.boolean(),
		/** Absent: no anchor stored, the mirror (cards from before #1103 too). */
		kind: v.optional(anchorKindValidator),
		/** What it asks, only while memory keeps the item; an event's also after its day. */
		questions: v.union(
			v.null(),
			v.object({ after: v.optional(v.string()), before: v.string() })
		),
		/**
		 * The anchor touches a loss, a breakup, their health or their care
		 * (`touchesCare`): no push names it and Telegram's reveal never quotes
		 * it. Staff still see it, as they see the item.
		 */
		touchesCare: v.boolean(),
	}),
	/** The anchor's answer they chose (#1103); absent on a feeling answer alone. */
	anchorAnswer: v.optional(anchorAnswerValidator),
	createdAt: v.number(),
	escalationDerived: v.boolean(),
	id: v.id("follow_up_cards"),
	outcomes: v.array(outcomeValidator),
	/** What helped? (#1109): the tool they picked. */
	picked: v.optional(stampedValidator),
	resolvedAt: v.optional(v.number()),
	/** The response the answer reads as; absent until answered. */
	response: v.optional(userResponseValidator),
	sessionId: v.id("sessions"),
	/** I'll do it (#1108): the tool its next step offered, and when an answer spent it. */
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
	/** The last What helped? pick they undid (#1114). */
	undone: v.optional(stampedValidator),
});
type FollowUpEntry = Infer<typeof followUpValidator>;

const named = (entry: AdminItem | null): NamedItem =>
	entry && {
		id: entry.item._id,
		inReach: entry.inReach,
		latest: entry.item.latest,
		origin: entry.item.origin,
		text: entry.item.text,
		type: entry.item.type,
		version: entry.item.version,
	};

/** Whether staff should know no push or Telegram reveal says this anchor. */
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

/** One follow-up as the admin memory view shows it. */
export function asFollowUp(f: AdminFollowUp): FollowUpEntry {
	const { card } = f;
	if (card.tier === "acute") {
		// `adminMemory` never gives an acute follow-up.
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
		sessionId: card.sessionId,
		status: card.status,
		tier: card.tier,
		...(card.anchorAnswer !== undefined && {
			anchorAnswer: card.anchorAnswer,
		}),
		...(card.helpedPick && {
			picked: { at: card.helpedPick.at, item: named(f.picked) },
		}),
		...(card.resolvedAt !== undefined && { resolvedAt: card.resolvedAt }),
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
