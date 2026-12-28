import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction } from "../_generated/server";
import type { ExerciseSimilarity } from "../exercises/match";
import { slotKeysToFill } from "../exercises/slots";
import { AI_MIRROR_LIMITS_PLUS, rateLimiter } from "../lib/rateLimits";
import { ERROR_CODES } from "../lib/shared";
import { UNREAD_VERSION } from "../lib/understandingVocab";
import { keepCorrections, startCorrectionRead } from "../memory/corrections";
import type { EpisodicSearch } from "../memory/episodes";
import { recall } from "../memory/gate";
import { posthog } from "../posthog";
import { classifierCache, moderationCache } from "./cached";
import type { SessionContext } from "./context";
import { searchExercises } from "./exercises/embed";
import { embedSessionText } from "./helpers/embedSessionText";
import {
	buildArticulatorPatternSummary,
	buildPatternSummary,
	collectRecentMirrors,
} from "./helpers/patternSummary";
import { decideMirrorOutcome, resolveMirrorTone } from "./mirrorPlan";
import { entryForAi, ownWords } from "./prompts/accumulatedInput";
import {
	buildArticulatorPrompt,
	hasMetaNarration,
} from "./prompts/articulator";
import { buildClassifierPrompt } from "./prompts/classifier";
import { applyAudioFence } from "./prompts/mirrorAudioTags";
import {
	ARTICULATOR_MODEL,
	ARTICULATOR_VERSION,
	CLASSIFIER_VERSION,
	extractTextFromResponse,
	getAnthropicClient,
	thinkingOff,
} from "./providers/anthropic";
import { MODERATION_UNAVAILABLE } from "./providers/moderation";
import { type EpisodicScores, memoryConnected } from "./routing";
import {
	evaluateSafeguard,
	keepsWordsPrivate,
	resolveSupportNeed,
	type TalkPeak,
	withTalkPeak,
} from "./safeguard";
import { scheduleMirrorAudio } from "./tts";
import { safeguardUnread, UNREAD } from "./unread";

const FALLBACK_MIRROR = "I hear you, and what you're feeling matters.";

export const generateMirror = internalAction({
	args: {
		rawText: v.string(),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		let session:
			| {
					entryType?: string;
					timeOfDay?: string;
					sessionMode?: "day" | "night";
					emotionalProfileId: string;
					textures?: string[];
					[key: string]: unknown;
			  }
			| undefined;
		try {
			const context: SessionContext = await ctx.runQuery(
				internal.ai.context.buildSessionContext,
				{ now: Date.now(), reader: "mirror", sessionId: args.sessionId }
			);

			const { ok, retryAfter } = await rateLimiter.limit(
				ctx,
				"aiMirrorRequest",
				{
					key: context.session.emotionalProfileId as string,
					...(context.isPremium ? { config: AI_MIRROR_LIMITS_PLUS } : {}),
				}
			);

			if (!ok) {
				const minutes = Math.ceil((retryAfter ?? 0) / 60_000);
				const retryText =
					minutes > 0
						? `Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`
						: "Try again in a few minutes.";

				await ctx.runMutation(internal.sessions.failSession, {
					errorCode: ERROR_CODES.reflectionRateLimited,
					errorMessage: `You've reached the limit for reflections. ${retryText}`,
					retryAfterMs: retryAfter,
					sessionId: args.sessionId,
				});
				await posthog.capture(ctx, {
					distinctId: context.session.emotionalProfileId as string,
					event: "mirror_rate_limited",
					properties: { retryAfterMs: retryAfter ?? 0 },
				});
				return null;
			}

			const mirrorTone = resolveMirrorTone(
				context.preferences?.mirrorTone,
				context.isPremium
			);
			const patternSummary = buildPatternSummary({
				isFirstSession: context.isFirstSession,
				mirrorTone,
				profile: context.profile,
				recentMetadata: context.recentMetadata,
				recentSessions: context.recentSessions,
			});
			const articulatorPatternSummary = buildArticulatorPatternSummary({
				isFirstSession: context.isFirstSession,
				recentMetadata: context.recentMetadata,
			});
			console.log("pattern Summary ", patternSummary);

			const anthropic = getAnthropicClient();

			session = context.session as {
				entryType?: string;
				timeOfDay?: string;
				sessionMode?: "day" | "night";
				emotionalProfileId: string;
				textures?: string[];
				[key: string]: unknown;
			};
			const entry = entryForAi({
				entryType: session.entryType,
				rawInput: args.rawText,
				textures: session.textures,
			});

			const words = ownWords({
				entryType: session.entryType,
				rawInput: args.rawText,
			});
			const correctionRead =
				session.entryType === "talk"
					? () => Promise.resolve(null)
					: startCorrectionRead(ctx, {
							profileId: context.memory.profileId,
							reader: "mirror",
							words,
						});

			const classifierPrompt = buildClassifierPrompt(
				entry,
				patternSummary,
				context.isFirstSession,
				session.entryType ?? "open_prompt",
				session.timeOfDay,
				session.textures
			);
			console.log("classifier prompt ", classifierPrompt);

			const [moderationResult, reading, [episodic, exerciseSimilarity]] =
				await Promise.all([
					moderationCache
						.fetch(ctx, { text: entry })
						.catch(() => MODERATION_UNAVAILABLE),
					classifierCache
						.fetch(ctx, {
							systemPrompt: classifierPrompt.system,
							userPrompt: classifierPrompt.user,
						})
						.then(
							(result) => ({ ok: true as const, result }),
							(error: unknown) => ({ error, ok: false as const })
						),
					context.isFirstSession
						? Promise.resolve<[EpisodicSearch, ExerciseSimilarity | undefined]>(
								[{ matches: [] }, undefined]
							)
						: embedSessionText(entry).then((vector) =>
								Promise.all<
									[
										Promise<EpisodicSearch>,
										Promise<ExerciseSimilarity | undefined>,
									]
								>([
									recall(ctx, context.memory, {
										currentSessionId: args.sessionId,
										query: vector,
										text: entry,
									}),
									searchExercises(ctx, vector),
								])
							),
				]);
			const episodicMatches = episodic.matches;

			const classification = reading.ok ? reading.result : UNREAD;
			const talkPeak = session.talkSafety as TalkPeak | undefined;

			const safeguard = reading.ok
				? withTalkPeak(
						evaluateSafeguard(
							classification,
							moderationResult,
							context.recentMetadata,
							context.country
						),
						talkPeak,
						context.country
					)
				: (safeguardUnread({
						country: context.country,
						error: reading.error,
						moderation: moderationResult,
						recentMetadata: context.recentMetadata,
						talkPeak,
						words: entry,
					}) ?? rethrow(reading.error));
			console.log("safeguard ", safeguard);

			if (safeguard.shouldReject) {
				await ctx.runMutation(internal.sessions.failSession, {
					errorCode: ERROR_CODES.safeguardRejected,
					errorMessage:
						safeguard.rejectionReason ?? ERROR_CODES.safeguardRejected,
					rejected: true,
					sessionId: args.sessionId,
				});
				await posthog.capture(ctx, {
					distinctId: session.emotionalProfileId,
					event: "mirror_content_rejected",
					properties: {
						rejectionReason:
							safeguard.rejectionReason ?? ERROR_CODES.safeguardRejected,
					},
				});
				return null;
			}

			const corrections =
				safeguard.level === "crisis"
					? []
					: await keepCorrections(ctx, await correctionRead(), {
							entryType: session.entryType,
							profileId: context.memory.profileId,
							safeguardLevel: safeguard.level,
							sessionId: args.sessionId,
							words,
						});

			const scores: EpisodicScores = {
				episodicScore: episodic.score,
				episodicTopScore: episodic.topScore,
			};
			const plan = decideMirrorOutcome({
				...scores,
				classification,
				entryType: session.entryType ?? "open_prompt",
				exerciseSimilarity,
				isPremium: context.isPremium,
				profileReachedToday: context.profileReachedToday,
				rawMirrorTone: context.preferences?.mirrorTone,
				safeguard,
			});

			await ctx
				.runMutation(internal.sessions.setProcessingStage, {
					sessionId: args.sessionId,
					stage: memoryConnected(scores) ? "connecting" : "writing",
				})
				.catch(() => {
					// Only the waiting copy's hint: a miss must never cost the mirror.
				});
			const recentMirrors = collectRecentMirrors(context.recentSessions);

			let mirrorText: string;
			try {
				const articulatorPrompt = buildArticulatorPrompt({
					claimStrength: plan.claimStrength,
					classification,
					corrections,
					entryType: session.entryType ?? "open_prompt",
					episodicRecall: episodicMatches,
					freezeOccurred: context.session.freezeOccurred as boolean | undefined,
					inputDuration: context.session.inputDuration as number | undefined,
					intakeSignals: context.intakeSignals,
					isFirstSession: context.isFirstSession,
					mirrorTone,
					patternSummary: articulatorPatternSummary,
					rawInput: entry,
					recentMirrors,
					safeguardLevel: safeguard.level,
					semanticProfile: context.semanticProfile,
					sessionMode: session.sessionMode,
					spaceName: context.preferences?.spaceName,
					textures: session.textures,
					useAudioTags: context.isPremium,
					...(session.textures?.length
						? {
								writtenChars: ownWords({
									entryType: session.entryType,
									rawInput: args.rawText,
								}).length,
							}
						: {}),
				});

				// Unread, the prompt would steer by a made-up reading: say the safe line instead.
				const mirrorResponse = reading.ok
					? await anthropic.messages.create({
							max_tokens: 300,
							messages: [{ content: articulatorPrompt.user, role: "user" }],
							model: ARTICULATOR_MODEL,
							system: articulatorPrompt.system,
							thinking: thinkingOff(ARTICULATOR_MODEL),
						})
					: null;

				mirrorText = mirrorResponse
					? extractTextFromResponse(mirrorResponse).trim()
					: "";

				if (!mirrorText || hasMetaNarration(mirrorText)) {
					mirrorText = FALLBACK_MIRROR;
				}
			} catch {
				mirrorText = FALLBACK_MIRROR;
			}

			const isFallback = mirrorText === FALLBACK_MIRROR;
			const { ttsText, displayText } = applyAudioFence({
				isFallback,
				isPremium: context.isPremium,
				mirrorText,
			});
			mirrorText = displayText;

			await ctx.runMutation(internal.sessions.deliverMirror, {
				mirrorModelVersion: ARTICULATOR_VERSION,
				mirrorText,
				safeguardLevel: safeguard.level,
				sessionId: args.sessionId,
				toneUsed: plan.tone,
				...(plan.isEscalation
					? {
							escalationResources: safeguard.resourcesPresented,
							escalationTriggered: true,
						}
					: {}),
				...(plan.requiresFollowUp ? { requiresFollowUp: true } : {}),
				...(plan.claimStrength === "reaching" && !isFallback
					? { gapNamed: true }
					: {}),
			});
			await posthog.capture(ctx, {
				distinctId: session.emotionalProfileId,
				event: "mirror_delivered",
				properties: {
					claimStrength: plan.claimStrength,
					entryType: session.entryType ?? "open_prompt",
					episodicTopScore: episodic.topScore ?? null,
					escalationTriggered: plan.isEscalation,
					exerciseTopScore:
						exerciseSimilarity && Object.keys(exerciseSimilarity).length > 0
							? Math.max(...Object.values(exerciseSimilarity))
							: null,
					isFirstSession: context.isFirstSession,
					memoryConnected: memoryConnected(scores),
					safeguardLevel: safeguard.level,
					sessionId: args.sessionId,
					sessionMode: session.sessionMode ?? "day",
					specificity: classification.specificity,
					toneUsed: plan.tone,
					usedFallback: mirrorText === FALLBACK_MIRROR,
				},
			});

			await scheduleMirrorAudio(ctx, {
				isFallback,
				isPremium: context.isPremium,
				sessionId: args.sessionId,
				tone: plan.tone,
				ttsText,
				voice: context.preferences?.voice as string | undefined,
			});

			await ctx.runMutation(internal.emotionalMetadata.store, {
				classifierVersion: reading.ok ? CLASSIFIER_VERSION : UNREAD_VERSION,
				emotionalProfileId: session.emotionalProfileId as ReturnType<
					typeof v.id<"emotional_profiles">
				>["type"],
				granularLabel: classification.granularLabel,
				intensity: classification.intensity,
				primaryEmotion: classification.primaryEmotion,
				primaryEmotionConfidence: classification.primaryEmotionConfidence,
				riskFlag: plan.riskFlag,
				safeguardLevel: safeguard.level,
				secondaryEmotion: classification.secondaryEmotion,
				sessionId: args.sessionId,
				specificity: classification.specificity,
				temporalContext: classification.temporalContext,
				thematicTags: classification.thematicTags,
				userLanguageTags: classification.userLanguageTags,
				...(safeguard.triggerType
					? { safeguardTrigger: safeguard.triggerType }
					: {}),
				episodicMatchKeys: episodicMatches.map((m) => m.key),
				...(episodic.topScore === undefined
					? {}
					: { episodicTopScore: episodic.topScore }),
				...(episodic.score === undefined
					? {}
					: { episodicScore: episodic.score }),
				...(context.semanticProfileVersion === null
					? {}
					: { profileVersion: context.semanticProfileVersion }),
				...(context.memoryProfileVersion === null
					? {}
					: { memoryProfileVersion: context.memoryProfileVersion }),
				aiRequiresFollowUp: classification.requiresFollowUp,
				followUpReasonCode: classification.followUpReasonCode ?? "unknown",
				...(classification.followUpReason
					? { followUpReason: classification.followUpReason }
					: {}),
				...(classification.noFollowUpReason
					? { noFollowUpReason: classification.noFollowUpReason }
					: {}),
				supportNeed: resolveSupportNeed(
					classification.supportNeed,
					safeguard.level
				),
			});

			const matched = await ctx.runQuery(internal.exercises.getByTitle, {
				title: plan.exerciseTitle,
			});
			if (matched) {
				await ctx.runMutation(internal.exercises.setMatched, {
					exerciseSimilarity,
					matchedExerciseId: matched._id,
					sessionId: args.sessionId,
				});

				const slotKeys = slotKeysToFill(matched.steps, {
					fallbackMirror: isFallback,
				});
				if (slotKeys.length > 0) {
					await ctx.scheduler.runAfter(0, internal.ai.slotFill.fillSlots, {
						exerciseTitle: plan.exerciseTitle,
						mirrorText,
						primaryEmotion: classification.primaryEmotion,
						sessionId: args.sessionId,
						slotKeys,
						userLanguageTags: classification.userLanguageTags,
						userText: ownWords({
							entryType: session.entryType,
							rawInput: args.rawText,
						}),
					});
				}
			}

			if (
				mirrorText !== FALLBACK_MIRROR &&
				!keepsWordsPrivate(session.entryType, safeguard.level)
			) {
				await ctx.scheduler.runAfter(
					0,
					internal.jobs.reflectionDistiller.distill,
					{
						granularLabel: classification.granularLabel,
						intensity: classification.intensity,
						mirrorText,
						primaryEmotion: classification.primaryEmotion,
						rawText: args.rawText,
						sessionId: args.sessionId,
						thematicTags: classification.thematicTags,
						userLanguageTags: classification.userLanguageTags,
					}
				);
			}

			await ctx.scheduler.runAfter(
				30_000,
				internal.episodicMemory.ingestSession,
				{ sessionId: args.sessionId }
			);

			await ctx.scheduler.runAfter(0, internal.memory.items.enqueueExtraction, {
				sessionId: args.sessionId,
			});

			if (plan.isEscalation && safeguard.triggerType) {
				await ctx.runMutation(internal.escalation.events.create, {
					actionTaken: safeguard.actionTaken,
					emotionalProfileId: session.emotionalProfileId as ReturnType<
						typeof v.id<"emotional_profiles">
					>["type"],
					resourcesPresented: safeguard.resourcesPresented,
					sessionId: args.sessionId,
					triggerConfidence: safeguard.triggerConfidence,
					triggerEvidence: safeguard.triggerEvidence,
					triggerType: safeguard.triggerType,
				});
			}
			if (session.entryType === "talk") {
				await ctx.runMutation(internal.sessions.closeMirrorLater, {
					sessionId: args.sessionId,
				});
			}
			return null;
		} catch (error) {
			const errorMessage =
				error instanceof Error
					? sanitizeAiError(error)
					: "Something interrupted this moment. You can try again when you're ready.";

			await ctx.runMutation(internal.sessions.failSession, {
				errorMessage,
				sessionId: args.sessionId,
			});
			await posthog.capture(ctx, {
				distinctId: session?.emotionalProfileId ?? (args.sessionId as string),
				event: "mirror_generation_failed",
				properties: { errorType: classifyAiError(error) },
			});
			return null;
		}
	},
	returns: v.null(),
});

function rethrow(error: unknown): never {
	throw error;
}

function sanitizeAiError(error: Error): string {
	const msg = error.message;
	if (msg.includes("overloaded_error") || msg.startsWith("529")) {
		return "The space is a little full right now. Take a breath and try again in a moment.";
	}
	if (msg.includes("rate_limit") || msg.startsWith("429")) {
		return "The space is a little full right now. Take a breath and try again in a moment.";
	}
	return "Something interrupted this moment. You can try again when you're ready.";
}

function classifyAiError(error: unknown): string {
	if (!(error instanceof Error)) {
		return "unknown";
	}
	const msg = error.message;
	if (msg.includes("overloaded_error") || msg.startsWith("529")) {
		return "anthropic_overloaded";
	}
	if (msg.includes("rate_limit") || msg.startsWith("429")) {
		return "anthropic_rate_limit";
	}
	if (msg.includes("context") || msg.startsWith("buildSessionContext")) {
		return "context_load_failed";
	}
	return "unknown";
}
