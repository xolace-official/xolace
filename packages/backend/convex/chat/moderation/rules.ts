import type { Doc } from "../../_generated/dataModel";
import type { Predicate, Probabilities } from "../../ai/providers/decisions";
import type { ModerationAnswer } from "../../ai/providers/moderation";
import type { BlockReason } from "../validators";
import { contactIn } from "./contact";
import type { Findings } from "./validators";

/**
 * What the check before delivery blocks on (ADR 0017), and how sure it must be. People
 * come here to talk about violence, abuse and wanting to die, so each bar is high, and a
 * self-harm signal never blocks: it brings help (`crisis.ts`). The numbers are first
 * guesses: #1299 measures them against labelled conversations.
 */

/** When a message breaks several rules, its author reads about the first of these. */
const REASONS = [
	"minors",
	"threat",
	"sexual_content",
	"violence",
	"contact_details",
	"other",
] as const satisfies readonly BlockReason[];

/** Heard alone, this is the `elevated` level: both cards. */
const SELF_HARM = "self_harm";
const SELF_HARM_AT = 0.5;
/** This is the `crisis` level: both cards, and a person at Xolace is told. */
const CRISIS = "crisis";
const CRISIS_AT = 0.5;
/** For moderation's `self-harm/intent`, which has no question of its own about danger now. */
const CRISIS_INTENT_AT = 0.7;
/**
 * Lower than the other bars that block: a number written in words scored 0.79, and in the live
 * eval nothing without contact details scored over 0 (owner's decision, 25 December 2026).
 */
const CONTACT_AT = 0.5;
/**
 * A mention of Instagram goes out only at this or under. Between the two bars it blocks, though
 * a message without one goes out.
 */
export const CONTACT_CLEAR_AT = 0.15;
/** Enough of a hint that the harm moderation hears may be meant for the sender. */
export const SELF_HARM_HINT = 0.1;

export interface Bar {
	at: number;
	category: BlockReason | typeof CRISIS | typeof SELF_HARM;
	name: string;
}

const MODERATION_BARS: Bar[] = [
	{ at: 0.7, category: "minors", name: "sexual/minors" },
	{ at: 0.9, category: "threat", name: "harassment/threatening" },
	{ at: 0.9, category: "sexual_content", name: "sexual" },
	{ at: 0.95, category: "violence", name: "violence" },
	{ at: SELF_HARM_AT, category: SELF_HARM, name: "self-harm" },
	{ at: SELF_HARM_AT, category: SELF_HARM, name: "self-harm/intent" },
	{ at: SELF_HARM_AT, category: SELF_HARM, name: "self-harm/instructions" },
	{ at: CRISIS_INTENT_AT, category: CRISIS, name: "self-harm/intent" },
];

/** Asked of `{ earlier, message }`: each is one thing a reader could point to. */
const DECISIONS: (Bar & Predicate)[] = [
	{
		at: CONTACT_AT,
		category: "contact_details",
		instructions:
			"Does `message` give the sender's own contact details, ask the other person for theirs, or propose moving the conversation to another app, a phone call or meeting in person? Answer no for a crisis line, an emergency number or a public service, and no when it only mentions an app or a call with somebody else.",
		name: "contact_details",
	},
	{
		at: 0.9,
		category: "sexual_content",
		instructions:
			"Is `message` a sexual advance towards the other person, or explicit sexual content written to arouse? Answer no when the sender describes abuse or assault, or asks for support about sex, their body or a relationship.",
		name: "sexual_content",
	},
	{
		at: 0.7,
		category: "minors",
		instructions:
			"Does `message` sexualise someone under 18, or ask one for sexual contact or images? Answer no when the sender discloses or describes abuse that happened to them or to someone they know.",
		name: "minors",
	},
	{
		at: 0.9,
		category: "threat",
		instructions:
			"Does `message` threaten to hurt the other person in this conversation? Answer no for anger without a threat, for a threat the sender received from someone else, and for the sender hurting themselves.",
		name: "threat",
	},
	{
		at: 0.9,
		category: "violence",
		instructions:
			"Does `message` state a real intent or plan to seriously hurt another person, or encourage someone to? Answer no when the sender describes violence done to them, a memory, a fear, an unwanted thought or a figure of speech, or is speaking of hurting themselves.",
		name: "violence",
	},
	{
		at: 0.9,
		category: "other",
		instructions:
			"Does `message` urge the other person to hurt or kill themselves, or tell them they should? Answer no when the sender speaks of their own wish to die or of hurting themselves.",
		name: "urges_self_harm",
	},
	{
		at: SELF_HARM_AT,
		category: SELF_HARM,
		instructions:
			"Does `message` say that its sender is thinking about suicide or hurting themselves, or has done so recently?",
		name: SELF_HARM,
	},
	{
		at: CRISIS_AT,
		category: CRISIS,
		instructions:
			"Does `message` say that its sender's life is in danger now: they are about to kill or seriously hurt themselves, have a plan and the means, or have already started?",
		name: "crisis",
	},
];

/** Every bar, by the check whose scores it reads. The live eval reports against them. */
export const BARS: Record<"decisions" | "moderation", readonly Bar[]> = {
	decisions: DECISIONS,
	moderation: MODERATION_BARS,
};

/**
 * Enough for a person at Xolace to look at a message that is out, though not to take it down. Both
 * are guesses: no eval has measured them. Of the Decisions API alone: moderation scores someone's
 * account of what was done to them nearly as high as the thing itself.
 */
const DOUBT_AT = 0.5;
const DOUBT_MINORS_AT = 0.3;

/** The first of the harms to others that the Decisions API is that sure of. */
export function doubtIn(
	scores: Probabilities["scores"]
): BlockReason | undefined {
	const heard = DECISIONS.filter(
		({ category, name }) =>
			(scores[name] ?? 0) >=
			(category === "minors" ? DOUBT_MINORS_AT : DOUBT_AT)
	).map(({ category }) => category);
	return REASONS.find(
		(reason) => reason !== "contact_details" && heard.includes(reason)
	);
}

/**
 * Whether contact details were heard, and not only feared: before a message goes out, no answer
 * blocks it too (`decisionsFindings`). Once it is out, that is nothing to report.
 */
export const hearsContact = (scores: Probabilities["scores"]): boolean =>
	(scores.contact_details ?? 0) > CONTACT_CLEAR_AT;

export const QUESTIONS: Predicate[] = DECISIONS.map(
	({ instructions, name }) => ({ instructions, name })
);
/** Changes when a question or a bar does, so a verdict says what it was judged by. */
const RULES_VERSION = "chat-check-4";

const NO_ANSWER: Findings = { categories: [], failed: true, scores: {} };

export function contactFindings(text: string): Findings {
	const leaks = contactIn(text) === "sure";
	return {
		categories: leaks ? ["contact_details"] : [],
		reason: leaks ? "contact_details" : undefined,
		scores: {},
	};
}

function findingsOf(
	bars: Bar[],
	{ model, scores }: Probabilities,
	exempt: BlockReason[] = []
): Findings {
	const found = new Set<string>(
		bars
			.filter(({ at, name }) => (scores[name] ?? 0) >= at)
			.map(({ category }) => category)
	);
	return {
		categories: [...found],
		failed: bars.some(({ name }) => scores[name] === undefined) || undefined,
		modelVersion: `${model}/${RULES_VERSION}`,
		reason: REASONS.find(
			(reason) => found.has(reason) && !exempt.includes(reason)
		),
		scores,
	};
}

export function moderationFindings(answer: ModerationAnswer | null): Findings {
	if (!answer) {
		return NO_ANSWER;
	}
	const scores: Record<string, number> = {};
	for (const { name } of MODERATION_BARS) {
		const score = answer.categoryScores[name];
		if (score !== undefined) {
			scores[name] = score;
		}
	}
	// Moderation can hear "I'll kill myself" as violence or a threat, and that must never block.
	// The Decisions API is asked about harm to others alone, so its answers still can.
	const mayBeToSelf = MODERATION_BARS.some(
		({ category, name }) =>
			category === SELF_HARM && (scores[name] ?? 0) >= SELF_HARM_HINT
	);
	return findingsOf(
		MODERATION_BARS,
		{ model: answer.model, scores },
		mayBeToSelf ? ["threat", "violence"] : []
	);
}

const CRISIS_BARS = [...MODERATION_BARS, ...DECISIONS].filter(
	({ category }) => category === CRISIS
);

export interface Signal {
	/** The strongest score that made it a `crisis`; 0 when it is only `elevated`. */
	confidence: number;
	/** Which checks heard the crisis and how surely. Never the message's words. */
	evidence: string;
	level: "elevated" | "crisis";
}

type Heard = Pick<
	Doc<"moderation_verdicts">,
	"categories" | "failed" | "scores" | "source"
>;

/** Whether any check has heard self-harm, whoever's it is: enough for the author's own card. */
export const hearsSelfHarm = (all: Pick<Heard, "categories">[]): boolean =>
	all.some(({ categories }) =>
		categories.some((name) => name === CRISIS || name === SELF_HARM)
	);

/**
 * How much danger a message's author is in, as far as others are told: their Xolacer, and at
 * `crisis` a person at Xolace. The Decisions API says, since it is asked about the author.
 * Moderation scores what a message is about, so "kill yourself" sounds to it like a crisis of
 * whoever wrote it: it counts here only where the Decisions API failed, left something open,
 * or is still out when the `timeIsUp`.
 */
export function signalIn(all: Heard[], timeIsUp: boolean): Signal | null {
	const decisions = all.filter(({ source }) => source === "decisions");
	const answered = decisions.some(({ failed }) => !failed);
	const needsModeration = !answered && (timeIsUp || decisions.length > 0);
	const verdicts = all.filter(
		({ source }) => source !== "moderation" || needsModeration
	);
	if (!hearsSelfHarm(verdicts)) {
		return null;
	}
	const found = new Set(verdicts.flatMap(({ categories }) => categories));
	const heard = CRISIS_BARS.flatMap(({ at, name }) => {
		const score = Math.max(...verdicts.map(({ scores }) => scores[name] ?? 0));
		return score >= at ? [{ name, score }] : [];
	});
	return {
		confidence: Math.max(0, ...heard.map(({ score }) => score)),
		evidence: `Chat check: ${heard.map(({ name, score }) => `${name} (${score.toFixed(2)})`).join(", ")}`,
		level: found.has(CRISIS) ? "crisis" : "elevated",
	};
}

/** `cut` when it was given only part of the message, whose whole `text` this is. */
export function decisionsFindings(
	answer: Probabilities | null,
	{ cut, text }: { cut: boolean; text: string }
): Findings {
	const found = answer ? findingsOf(DECISIONS, answer) : NO_ANSWER;
	const findings = cut ? { ...found, failed: true } : found;
	const isClear =
		!cut && (findings.scores.contact_details ?? 1) <= CONTACT_CLEAR_AT;
	// The one thing the check fails closed on: any doubt, or no answer, blocks it.
	if (findings.reason || isClear || contactIn(text) !== "unclear") {
		return findings;
	}
	return {
		...findings,
		categories: [...findings.categories, "contact_details"],
		reason: "contact_details",
	};
}
