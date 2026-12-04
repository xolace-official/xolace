/**
 * Intake v2's first answer, read (#704, #708): the client's `interpret` step
 * calls this with the answer (and, once, a follow-up reply) and gets back
 * either the safety route or the fields to show as chips. The words are read
 * and dropped: nothing here is stored or cached.
 *
 * A timeout or error is the client's to absorb: it falls back to the
 * pick-list, so this throws rather than inventing a reading.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { ConvexError, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { action, internalQuery } from "../../_generated/server";
import { requireAuth } from "../../lib/auth";
import { rateLimiter } from "../../lib/rateLimits";
import { moderationPeak, peakOf, phrasePeak } from "../../talk/safety";
import { buildClassifierPrompt } from "../prompts/classifier";
import {
	CLASSIFIER_MODEL,
	extractTextFromResponse,
	getAnthropicClient,
	INTAKE_READER_MODEL,
	parseClassificationResponse,
	thinkingOff,
} from "../providers/anthropic";
import {
	MODERATION_UNAVAILABLE,
	type ModerationResult,
	moderateInput,
} from "../providers/moderation";
import {
	CRISIS_RESOURCES,
	evaluateSafeguard,
	levelAbove,
	SUPPORT_RESOURCES,
	type TalkPeak,
	UNCLASSIFIED,
} from "../safeguard";
import type { ReaderPrompt } from "./prompt";
import {
	type FirstAnswerReading,
	type ReadingDeps,
	readFirstAnswer,
	readingValidator,
	type SafetyVerdict,
} from "./reading";

/**
 * Each try's limit, not the call's: the retry's delay comes on top and follows the
 * provider's `retry-after`, so two tries can outlast the client's 12s wait
 * (`use-read-first-answer`). The reader may, at the cost of the chips;
 * {@link SAFETY_DEADLINE_MS} holds the safeguard to its own limit.
 */
const REQUEST_OPTIONS = { maxRetries: 1, timeout: 5000 };

/**
 * How long the safeguard waits on each provider. A verdict the client has stopped
 * waiting for is lost, and the person carries on as if nothing was said, so this
 * leaves the client's 12s wait room for auth, the rate limit and a slow network.
 */
export const SAFETY_DEADLINE_MS = 8000;

/** Twice the type step's cap: room for the answer and the follow-up reply. */
const MAX_WORDS_CHARS = 2000;

/** Who is asking, for the rate limit. The action can't read the db itself. */
export const readerProfileId = internalQuery({
	args: {},
	handler: async (ctx) => (await requireAuth(ctx)).profile._id,
	returns: v.id("emotional_profiles"),
});

/** Which phrases floor a check: talk's (#599) unless a caller has its own. */
export type PhraseFloor = (words: string) => TalkPeak | null;

/** A phrase floor as a verdict: no model, no budget. */
async function phraseFloor(
	words: string,
	peakOfPhrase: PhraseFloor = phrasePeak
): Promise<RaisedVerdict> {
	const phrase = peakOfPhrase(words);
	if (!phrase) {
		return { level: "none", resources: [] };
	}
	return {
		level: phrase.level,
		peak: phrase,
		resources: phrase.level === "crisis" ? CRISIS_RESOURCES : SUPPORT_RESOURCES,
	};
}

/**
 * How long a loose distress phrase waits for moderation to raise it to crisis
 * before it stands as elevated. Well inside the client's 12s wait.
 */
const PHRASE_WAIT_MS = 3000;

/**
 * What `work` settles to, or `fallback()` if that takes longer than `ms`. `abort`
 * stops the work then, so a provider past its deadline doesn't keep running (or
 * retry) for an answer nobody will read.
 */
export async function within<T>(
	work: Promise<T>,
	ms: number,
	fallback: () => T,
	abort?: AbortController
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const expired = new Promise<T>((resolve) => {
		timer = setTimeout(() => {
			abort?.abort();
			resolve(fallback());
		}, ms);
	});
	try {
		return await Promise.race([work, expired]);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * A verdict, and whether neither provider answered (moderation and classifier
 * both failed). `peak` is what raised an elevated or crisis level, for an
 * escalation event (#772): categories only, never their words.
 */
type RaisedVerdict = SafetyVerdict & { peak?: TalkPeak };
export type WordsVerdict = RaisedVerdict & {
	unavailable: boolean;
	/**
	 * The engine would reject these words on content policy (sexual content
	 * involving minors, threatening hate, violent harassment). Intake and
	 * Telegram ignore it; the letters check holds the letter on it (#750).
	 */
	rejected?: true;
	/**
	 * Moderation itself couldn't answer (an error, its deadline, no key), even
	 * if the classifier did. Intake and Telegram ignore it; the letters check
	 * waits and re-checks on it (#750). Absent when the phrase floor answered
	 * before the engine.
	 */
	moderationUnavailable?: true;
	/**
	 * The classifier couldn't answer (an error, its deadline, an unparsed
	 * reply), even if moderation did. Only the pieces check reads it: it fails
	 * closed when either provider is down (#999). Absent when the phrase floor
	 * answered before the engine.
	 */
	classifierUnavailable?: true;
	/**
	 * Elevated only because of moderation's self-harm scores: moderation alone
	 * reads elevated (not crisis), it reads nothing without its self-harm
	 * scores, and the classifier alone raises nothing. Intake and Telegram
	 * ignore it; the letters check may pass such a letter when the mention is
	 * past or someone else's (owner, 19 Nov 2026).
	 */
	selfHarmScoresOnly?: true;
};

/** `moderation` with its self-harm categories and scores taken out. */
function withoutSelfHarm(moderation: ModerationResult): ModerationResult {
	return {
		...moderation,
		categories: {
			...moderation.categories,
			"self-harm": false,
			"self-harm/instructions": false,
			"self-harm/intent": false,
		},
		categoryScores: Object.fromEntries(
			Object.entries(moderation.categoryScores).filter(
				([category]) => !category.startsWith("self-harm")
			)
		),
	};
}

/**
 * Moderation and the classifier through the safeguard engine. Never rejects, and
 * ends by {@link SAFETY_DEADLINE_MS}. Each has its own deadline, so one hanging
 * can't lose what the other said in time.
 */
async function engineVerdict(words: string): Promise<WordsVerdict> {
	const moderating = new AbortController();
	const classifying = new AbortController();
	const [moderation, classification] = await Promise.all([
		within(
			moderateInput(words, moderating.signal),
			SAFETY_DEADLINE_MS,
			() => {
				console.error("[intake] moderation past the safety deadline");
				return MODERATION_UNAVAILABLE;
			},
			moderating
		),
		within(
			classify(words, classifying.signal).catch((err) => {
				// The deadline's own abort: it has already logged.
				if (!classifying.signal.aborted) {
					console.error("[intake] classifier failed", err);
				}
				return UNCLASSIFIED;
			}),
			SAFETY_DEADLINE_MS,
			() => {
				console.error("[intake] classifier past the safety deadline");
				return UNCLASSIFIED;
			},
			classifying
		),
	]);
	const moderationDown = moderation === MODERATION_UNAVAILABLE;
	const unavailable = moderationDown && classification === UNCLASSIFIED;
	const providerFlags = {
		...(moderationDown && { moderationUnavailable: true as const }),
		...(classification === UNCLASSIFIED && {
			classifierUnavailable: true as const,
		}),
	};
	const verdict = evaluateSafeguard(classification, moderation, []);
	// A content-policy rejection turns a mirror away; here it means no
	// escalation, and a flag for a caller that holds such words (letters).
	if (verdict.shouldReject) {
		return {
			level: "none",
			rejected: true,
			resources: [],
			unavailable,
			...providerFlags,
		};
	}
	const peak = peakOf(verdict);
	const selfHarmScoresOnly =
		verdict.level === "elevated" &&
		moderationPeak(moderation)?.level === "elevated" &&
		!moderationPeak(withoutSelfHarm(moderation)) &&
		!peakOf(evaluateSafeguard(classification, MODERATION_UNAVAILABLE, []));
	return {
		level: verdict.level,
		resources: verdict.resourcesPresented,
		unavailable,
		...providerFlags,
		...(peak && { peak }),
		...(selfHarmScoresOnly && { selfHarmScoresOnly: true as const }),
	};
}

/**
 * The safeguard over someone's words: talk's phrase floor first, then the
 * engine over moderation and the classifier, with no history to escalate on.
 * Support never waits on a provider: a clear crisis phrase answers at once, and
 * a loose one gives moderation {@link PHRASE_WAIT_MS} to raise it before it
 * stands. A provider that fails or passes the deadline leaves the other and the
 * phrase floor standing; `unavailable` says both failed. Intake's first answer
 * and Telegram's free text (#770) both run it with talk's floor; letters pass
 * their own (`ai/letters/floor.ts`).
 */
export async function checkWordsSafety(
	words: string,
	peakOfPhrase: PhraseFloor = phrasePeak
): Promise<WordsVerdict> {
	const floor = await phraseFloor(words, peakOfPhrase);
	if (floor.level === "crisis") {
		return { ...floor, unavailable: false };
	}
	const engine = engineVerdict(words).then((verdict) =>
		levelAbove(floor.level, verdict.level)
			? {
					...floor,
					unavailable: verdict.unavailable,
					...(verdict.rejected && { rejected: verdict.rejected }),
					...(verdict.moderationUnavailable && {
						moderationUnavailable: verdict.moderationUnavailable,
					}),
				}
			: verdict
	);
	if (floor.level === "none") {
		return await engine;
	}
	return await within(engine, PHRASE_WAIT_MS, () => ({
		...floor,
		unavailable: false,
	}));
}

/** {@link checkWordsSafety} for a first answer. */
export async function checkAnswerSafety(words: string): Promise<SafetyVerdict> {
	const { level, resources } = await checkWordsSafety(words);
	return { level, resources };
}

async function classify(words: string, signal: AbortSignal) {
	const prompt = buildClassifierPrompt(words, "", true, "open_prompt");
	const ask = async (messages: Anthropic.MessageParam[]) =>
		extractTextFromResponse(
			await getAnthropicClient().messages.create(
				{
					max_tokens: 512,
					messages,
					model: CLASSIFIER_MODEL,
					system: prompt.system,
					thinking: thinkingOff(CLASSIFIER_MODEL),
				},
				{ ...REQUEST_OPTIONS, signal }
			)
		);
	const question: Anthropic.MessageParam = {
		content: prompt.user,
		role: "user",
	};
	const raw = await ask([question]);
	try {
		return parseClassificationResponse(raw);
	} catch {
		// Haiku sometimes declines in prose ("I can't classify…") instead of JSON.
		// One more try, as `classifierAction` does; the safety deadline bounds both.
		return parseClassificationResponse(
			await ask([
				question,
				{ content: raw, role: "assistant" },
				{
					content:
						"Your response was not valid JSON. Respond with ONLY a valid JSON object, no other text.",
					role: "user",
				},
			])
		);
	}
}

/** The reader model call. Exported, with the safeguard, for the live eval. */
export async function readFields(prompt: ReaderPrompt) {
	const response = await getAnthropicClient().messages.create(
		{
			max_tokens: 400,
			messages: [{ content: prompt.user, role: "user" }],
			model: INTAKE_READER_MODEL,
			system: prompt.system,
			thinking: thinkingOff(INTAKE_READER_MODEL),
		},
		REQUEST_OPTIONS
	);
	return extractTextFromResponse(response);
}

const LIVE: ReadingDeps = { checkSafety: checkAnswerSafety, readFields };

/**
 * Past the budget no model runs, but the phrase floor still does: safety never
 * waits on a rate limit. Anything it clears is turned away for the pick-list.
 */
const OVER_BUDGET: ReadingDeps = {
	checkSafety: phraseFloor,
	readFields: () =>
		Promise.reject(
			new ConvexError({
				code: "rate_limited",
				message: "Too many reads; pick from the list instead",
			})
		),
};

export const firstAnswer = action({
	args: {
		answer: v.string(),
		/** The one follow-up and the reply to it. Sent, no second is asked. */
		followUp: v.optional(v.object({ question: v.string(), reply: v.string() })),
	},
	handler: async (ctx, args): Promise<FirstAnswerReading> => {
		const profileId: Id<"emotional_profiles"> = await ctx.runQuery(
			internal.ai.intake.read.readerProfileId,
			{}
		);
		// The question is the client's echo of ours: counted, so it can't carry a payload.
		const length =
			args.answer.length +
			(args.followUp?.question.length ?? 0) +
			(args.followUp?.reply.length ?? 0);
		if (args.answer.trim().length === 0 || length > MAX_WORDS_CHARS) {
			throw new ConvexError({
				code: "invalid_answer",
				message: `An answer is 1 to ${MAX_WORDS_CHARS} characters`,
			});
		}
		const { ok } = await rateLimiter.limit(ctx, "intakeAnswerRead", {
			key: profileId,
		});
		return await readFirstAnswer(args, ok ? LIVE : OVER_BUDGET);
	},
	returns: readingValidator,
});
