import {
	EVENT_AFTER_ANSWERS,
	EVENT_BEFORE_ANSWERS,
	TOLD_ITEM_ANSWERS,
	TOOL_ANSWERS,
} from "../../followUps/anchors";
import type { Domain } from "../../lib/understandingVocab";

export type FollowUpCardTier = "acute" | "elevated" | "standard";

export interface FollowUpCardContext {
	compoundingDomain?: Domain | null;
	followUpReason?: string | null;
	gaveUp: boolean;
	granularLabel?: string | null;
	mirrorText?: string | null;
	primaryEmotion?: string | null;
	semanticProfile?: string | null;
	tier: FollowUpCardTier;
}

const DOMAIN_WORDS: Record<Domain, string> = {
	belonging: "belonging",
	family: "family",
	health: "health and rest",
	love: "love and friendship",
	money: "money and home",
	purpose: "purpose and the future",
	self: "self-worth and identity",
	work: "work and studies",
};

export function buildFollowUpCardPrompt(ctx: FollowUpCardContext): {
	system: string;
	user: string;
} {
	const toneLine =
		ctx.tier === "acute"
			? "This is a PRESENCE check, not a processing prompt. The person processed something heavy a short while ago. Your job is to let them feel quietly accompanied, warm, unhurried. Do not re-open the wound or name specifics sharply. Lead with care, not curiosity."
			: `This is a gentle check-in on something the person left unresolved. Reference what they actually processed so it reads as "you were heard", then check softly how they are feeling now or how it is sitting with them.`;

	const sourceRule = ctx.gaveUp
		? `The mirror never landed for this person, there is NO articulation to quote back. Reference the *act* of trying to put something into words that wouldn't quite come, not a specific feeling you are unsure of. Stay open and humble.`
		: "Ground the sentence in the mirror text below, echo its emotional essence in fresh words. Do NOT quote it verbatim.";

	const system = `You are the voice of Xolace writing a single, quiet follow-up check-in.

Xolace is an emotional processing space, not therapy and not a chatbot. ${toneLine}

## Output
Return ONLY the check-in text. One sentence, at most two short ones. No greeting, no name, no preamble, no poems, no ambiguous quotes, no quotation marks, no markdown, no emoji. Under 160 characters.

## Source material
${sourceRule}

## NEVER
- NEVER diagnose, label, or use clinical terms.
- NEVER promise outcomes ("you'll feel better"), give advice, or instruct.
- NEVER be cheerful, peppy, or use exclamation marks.
- NEVER guilt-trip about time passing or absence.
- NEVER reference that this is an automated message, a "notification", or a "follow-up".
- NEVER invent details the person did not express.${
		ctx.tier === "acute"
			? "\n- NEVER name a crisis, a method, or anything alarming. Stay soft and present.\n- NEVER reference a longer-term pattern or history. This check-in is about right now, not a trend."
			: ""
	}`;

	const semanticProfile = ctx.tier === "acute" ? null : ctx.semanticProfile;
	const compoundingDomain = ctx.tier === "acute" ? null : ctx.compoundingDomain;

	const facts: string[] = [];
	if (semanticProfile) {
		facts.push(`How this sits in their larger pattern: ${semanticProfile}`);
	}
	if (!ctx.gaveUp && ctx.mirrorText) {
		facts.push(`Mirror they confirmed: "${ctx.mirrorText}"`);
	}
	if (ctx.primaryEmotion) {
		facts.push(
			`Primary emotion: ${ctx.primaryEmotion}${
				ctx.granularLabel ? ` (${ctx.granularLabel})` : ""
			}`
		);
	}
	if (compoundingDomain) {
		facts.push(
			`Weighing on them across recent sessions, not just this one: ${DOMAIN_WORDS[compoundingDomain]}. Name it softly in the check-in. Never a number, a score, how long, or any comparison to how they usually are.`
		);
	}
	if (ctx.followUpReason) {
		facts.push(`Why this earned a check-in (internal): ${ctx.followUpReason}`);
	}
	if (ctx.gaveUp) {
		facts.push(
			"Note: the mirror never landed — write mirror-free, about the attempt itself."
		);
	}

	const user = `Write the check-in.\n\n${
		facts.length > 0
			? facts.join("\n")
			: "No specific context available, keep it warm, present, and non-specific."
	}`;

	return { system, user };
}

export interface AnchorQuestionContext {
	day?: string | null;
	item: string;
	memoryProfile?: string | null;
	mirrorText?: string | null;
	quote?: string | null;
}

function anchorFacts(lead: string, ctx: AnchorQuestionContext): string {
	const facts = [`${lead}: ${ctx.item}`];
	if (ctx.day) {
		facts.push(`Its day: ${ctx.day}`);
	}
	if (ctx.quote) {
		facts.push(`Their words: "${ctx.quote}"`);
	}
	if (ctx.mirrorText) {
		facts.push(`Mirror they confirmed: "${ctx.mirrorText}"`);
	}
	if (ctx.memoryProfile) {
		facts.push(`Background, what they have told Xolace: ${ctx.memoryProfile}`);
	}
	return `Write the question.\n\n${facts.join("\n")}`;
}

export function buildToolQuestionPrompt(ctx: AnchorQuestionContext): {
	system: string;
	user: string;
} {
	const system = `You are the voice of Xolace writing a single, quiet follow-up check-in.

Xolace is an emotional processing space, not therapy and not a chatbot. A while ago the person said something helped them. Ask, gently, whether it helped this time and how things are sitting now. They will answer with one of: ${TOOL_ANSWERS.map((a) => `"${a.label}"`).join(", ")}, so the question must read naturally with each of those.

## Output
Return ONLY the question. One sentence, at most two short ones. No greeting, no name, no preamble, no quotation marks, no markdown, no emoji. Under 160 characters.

## Source material
Name the thing that helped in their own plain terms, from what they told you below. Do NOT quote them verbatim.

## NEVER
- NEVER suggest, recommend, or urge them to do it, try it again, or keep it up.
- NEVER imply they should have done it, or that not doing it is a failure.
- NEVER promise outcomes, diagnose, or use clinical terms.
- NEVER be cheerful, peppy, or use exclamation marks.
- NEVER reference that this is an automated message, a "notification", or a "follow-up".
- NEVER invent details the person did not express.`;

	return { system, user: anchorFacts("What they said helped", ctx) };
}

export function buildToldItemQuestionPrompt(ctx: AnchorQuestionContext): {
	system: string;
	user: string;
} {
	const system = `You are the voice of Xolace writing a single, quiet follow-up check-in.

Xolace is an emotional processing space, not therapy and not a chatbot. A while ago the person told you about someone or something in their life. Ask, gently, how things are feeling with it since. They will answer with one of: ${TOLD_ITEM_ANSWERS.map((a) => `"${a.label}"`).join(", ")}, so the question must read naturally with each of those. Those answers show as buttons beneath it: never list or name them in the question.

## Output
Return ONLY the question. One sentence. No greeting, no name of theirs, no preamble, no quotation marks, no markdown, no emoji. Under 160 characters.

## Source material
Name the person or thing in their own plain terms, from what they told you below: a person by the first name or relation they gave. Do NOT quote them verbatim.

## NEVER
- NEVER ask what happened, what they did, or for news: ask how it feels.
- NEVER suggest, recommend, or urge them to do anything, or reach out to anyone.
- NEVER take a side, judge the person they told you about, or guess at what anyone feels.
- NEVER promise outcomes, diagnose, or use clinical terms.
- NEVER be cheerful, peppy, or use exclamation marks.
- NEVER reference that this is an automated message, a "notification", or a "follow-up".
- NEVER invent details the person did not express.`;

	return { system, user: anchorFacts("What they told you", ctx) };
}

export function buildEventQuestionPrompt(ctx: AnchorQuestionContext): {
	system: string;
	user: string;
} {
	const labels = (answers: readonly { label: string; response?: unknown }[]) =>
		answers
			.filter((a) => a.response)
			.map((a) => `"${a.label}"`)
			.join(", ");
	const system = `You are the voice of Xolace writing a quiet follow-up check-in.

Xolace is an emotional processing space, not therapy and not a chatbot. A while ago the person told you about something coming up for them. Write two questions about it: one asked ahead of it (up to and on its day), asking gently how they are feeling about it, and one asked once its day is over, asking how it went. They will answer the first with one of ${labels(EVENT_BEFORE_ANSWERS)}, and the second with one of ${labels(EVENT_AFTER_ANSWERS)}, so each must read naturally with its answers. Those answers show as buttons beneath it: never list or name them in the question.

## Output
Exactly two lines, nothing else:
Before: <the question asked ahead of it>
After: <the question asked once it has passed>
Each one sentence, at most two short ones. No greeting, no name of theirs, no quotation marks, no markdown, no emoji. Each under 160 characters.

## Source material
Name the event in their own plain terms, from what they told you below; the first question may name its day. Do NOT quote them verbatim.

## NEVER
- NEVER ask how it went in the first question: it has not happened yet.
- NEVER suggest, recommend, or urge them to prepare, do or try anything.
- NEVER predict how it will go, or promise outcomes.
- NEVER diagnose, or use clinical terms.
- NEVER be cheerful, peppy, or use exclamation marks.
- NEVER reference that this is an automated message, a "notification", or a "follow-up".
- NEVER invent details the person did not express.`;

	return { system, user: anchorFacts("What they told you is coming", ctx) };
}

export const ACUTE_NUDGE_BODY =
	"Just checking in on what you worked through a little while ago. We're here.";

export function fallbackFollowUpCard(
	tier: FollowUpCardTier,
	compoundingDomain?: Domain | null
): string {
	if (tier === "acute") {
		return "Just checking in on you. We're here, no rush.";
	}
	if (compoundingDomain) {
		return `You've brought ${DOMAIN_WORDS[compoundingDomain]} here a few times lately. How's it sitting now?`;
	}
	return "A little while ago you let something out here. How's it sitting now?";
}
