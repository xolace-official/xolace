import type Anthropic from "@anthropic-ai/sdk";
import { ConvexError, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { action, internalQuery } from "../../_generated/server";
import { requireAuth } from "../../lib/auth";
import { within } from "../../lib/deadline";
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
	evaluateSafeguard,
	levelAbove,
	resourcesFor,
	type TalkPeak,
	UNCLASSIFIED,
} from "../safeguard";
import type { ReaderPrompt } from "./prompt";
import {
	type FirstAnswerReading,
	parseObject,
	type ReadingDeps,
	readFirstAnswer,
	readingValidator,
	type SafetyVerdict,
} from "./reading";

const REQUEST_OPTIONS = { maxRetries: 1, timeout: 5000 };

export const SAFETY_DEADLINE_MS = 8000;

const MAX_WORDS_CHARS = 2000;

export const readerProfileId = internalQuery({
	args: {},
	handler: async (ctx) => (await requireAuth(ctx)).profile._id,
	returns: v.id("emotional_profiles"),
});

export type PhraseFloor = (words: string) => TalkPeak | null;

function phraseFloor(
	words: string,
	peakOfPhrase: PhraseFloor = phrasePeak,
	country?: string | null
): RaisedVerdict {
	const phrase = peakOfPhrase(words);
	if (!phrase) {
		return { level: "none", resources: [] };
	}
	return {
		level: phrase.level,
		peak: phrase,
		resources: resourcesFor(
			phrase.level === "crisis" ? "crisis" : "support",
			country
		),
	};
}

const PHRASE_WAIT_MS = 3000;

type RaisedVerdict = SafetyVerdict & { peak?: TalkPeak };
export type WordsVerdict = RaisedVerdict & {
	unavailable: boolean;
	rejected?: true;
	moderationUnavailable?: true;
	classifierUnavailable?: true;
	selfHarmScoresOnly?: true;
};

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

async function engineVerdict(
	words: string,
	country: string | null | undefined
): Promise<WordsVerdict> {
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
	const verdict = evaluateSafeguard(classification, moderation, [], country);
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

export async function checkWordsSafety(
	words: string,
	peakOfPhrase: PhraseFloor = phrasePeak,
	country?: string | null
): Promise<WordsVerdict> {
	const floor = phraseFloor(words, peakOfPhrase, country);
	if (floor.level === "crisis") {
		return { ...floor, unavailable: false };
	}
	const engine = engineVerdict(words, country).then((verdict) =>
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

export async function checkAnswerSafety(
	words: string,
	country?: string | null
): Promise<SafetyVerdict> {
	const { level, resources } = await checkWordsSafety(
		words,
		phrasePeak,
		country
	);
	return { level, resources };
}

type Ask = (messages: Anthropic.MessageParam[]) => Promise<string>;

/** Haiku sometimes answers in prose ("I can't classify…") instead of JSON, so ask once more. */
async function askForJson<T>(
	ask: Ask,
	user: string,
	parse: (raw: string) => T
): Promise<T> {
	const question: Anthropic.MessageParam = { content: user, role: "user" };
	const raw = await ask([question]);
	try {
		return parse(raw);
	} catch {
		return parse(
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

async function classify(words: string, signal: AbortSignal) {
	const prompt = buildClassifierPrompt(words, "", true, "open_prompt");
	return await askForJson(
		async (messages) =>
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
			),
		prompt.user,
		parseClassificationResponse
	);
}

export async function readFields(prompt: ReaderPrompt) {
	return await askForJson(
		async (messages) =>
			extractTextFromResponse(
				await getAnthropicClient().messages.create(
					{
						max_tokens: 400,
						messages,
						model: INTAKE_READER_MODEL,
						system: prompt.system,
						thinking: thinkingOff(INTAKE_READER_MODEL),
					},
					REQUEST_OPTIONS
				)
			),
		prompt.user,
		parseObject
	);
}

const live = (country: string | null): ReadingDeps => ({
	checkSafety: (words) => checkAnswerSafety(words, country),
	readFields,
});

const overBudget = (country: string | null): ReadingDeps => ({
	checkSafety: (words) =>
		Promise.resolve(phraseFloor(words, phrasePeak, country)),
	readFields: () =>
		Promise.reject(
			new ConvexError({
				code: "rate_limited",
				message: "Too many reads; pick from the list instead",
			})
		),
});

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
		const country = await ctx.runQuery(
			internal.preferences.country.ofCaller,
			{}
		);
		return await readFirstAnswer(args, (ok ? live : overBudget)(country));
	},
	returns: readingValidator,
});
