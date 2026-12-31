import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction } from "../_generated/server";
import type { ExerciseSimilarity } from "../exercises/match";
import { ERROR_CODES } from "../lib/shared";
import { keepCorrections, startCorrectionRead } from "../memory/corrections";
import type { EpisodicSearch } from "../memory/episodes";
import { recall } from "../memory/gate";
import { posthog } from "../posthog";
import type { Opening } from "../sessions/opening";
import { MAX_TURNS } from "../sessionTurns";
import { moderationCache } from "./cached";
import { searchExercises } from "./exercises/embed";
import { embedSessionText } from "./helpers/embedSessionText";
import {
	buildArticulatorPatternSummary,
	buildPatternSummary,
	collectRecentMirrors,
} from "./helpers/patternSummary";
import { resolveMirrorTone } from "./mirrorPlan";
import {
	buildAccumulatedInput,
	entryForAi,
	type RefinementTurn,
	writtenSoFar,
	wroteInRefinement,
} from "./prompts/accumulatedInput";
import {
	buildArticulatorPrompt,
	hasMetaNarration,
} from "./prompts/articulator";
import { buildClassifierPrompt } from "./prompts/classifier";
import { applyAudioFence } from "./prompts/mirrorAudioTags";
import { withoutOpeningWords } from "./prompts/opening";
import {
	ARTICULATOR_MODEL,
	ARTICULATOR_VERSION,
	CLASSIFIER_VERSION,
	extractTextFromResponse,
	getAnthropicClient,
	thinkingOff,
} from "./providers/anthropic";
import { MODERATION_UNAVAILABLE } from "./providers/moderation";
import { readEntry } from "./readEntry";
import { memoryConnected, routeClaimStrength } from "./routing";
import {
	evaluateSafeguard,
	levelAbove,
	resolveSupportNeed,
	type SafeguardResult,
} from "./safeguard";
import { scheduleMirrorAudio } from "./tts";
import { EntryUnread, mayAnswerUnread, safeguardUnread } from "./unread";

const FALLBACK_MIRROR =
	"I hear you more clearly now. What you're feeling deserves to be seen.";

export const handleClarification = internalAction({
	args: {
		additionalRawText: v.optional(v.string()),
		sessionId: v.id("sessions"),
		turnNumber: v.number(),
	},
	handler: async (ctx, args) => {
		let session:
			| {
					mirrorText?: string;
					emotionalProfileId: string;
					entryType?: string;
					inputDuration?: number;
					freezeOccurred?: boolean;
					opening?: Opening;
					textures?: string[];
					escalationTriggered?: boolean;
					gapNamed?: boolean;
					[key: string]: unknown;
			  }
			| undefined;
		try {
			const context = await ctx.runQuery(
				internal.ai.context.buildSessionContext,
				{ now: Date.now(), reader: "clarify", sessionId: args.sessionId }
			);

			session = context.session as {
				mirrorText?: string;
				emotionalProfileId: string;
				entryType?: string;
				inputDuration?: number;
				freezeOccurred?: boolean;
				opening?: Opening;
				textures?: string[];
				[key: string]: unknown;
			};

			type MetadataType = {
				classifierVersion: string;
				primaryEmotion: string;
				primaryEmotionConfidence: number;
				granularLabel?: string;
				secondaryEmotion?: string;
				intensity: number;
				specificity: number;
				thematicTags: string[];
				userLanguageTags: string[];
				temporalContext?: "past_focused" | "present_focused" | "future_focused";
				episodicMatchKeys?: string[];
				episodicTopScore?: number;
				episodicScore?: number;
				supportNeed?: "none" | "light" | "active";
				safeguardLevel?: "none" | "gentle" | "elevated" | "crisis";
			} | null;

			const metadata: MetadataType = await ctx.runQuery(
				internal.emotionalMetadata.getBySessionInternal,
				{ sessionId: args.sessionId }
			);

			if (!metadata) {
				await ctx.runMutation(internal.sessions.failSession, {
					errorMessage: "No classification found for refinement",
					sessionId: args.sessionId,
				});
				return;
			}

			const turns = (context.turns as unknown as RefinementTurn[]).map((t) =>
				t.turnNumber === args.turnNumber && !t.userInput
					? { ...t, userInput: args.additionalRawText }
					: t
			);
			const currentTurn = turns.find((t) => t.turnNumber === args.turnNumber);
			const userFeedback = currentTurn?.userFeedback;
			const addedText = (currentTurn?.userInput ?? "").trim();

			const correctionRead =
				addedText.length > 0 && session.entryType !== "talk"
					? startCorrectionRead(ctx, {
							profileId: context.memory.profileId,
							reader: "clarify",
							words: addedText,
						})
					: () => Promise.resolve(null);

			const accumulatedInput = buildAccumulatedInput(
				entryForAi({
					entryType: session.entryType,
					rawInput: (session.rawInput as string | undefined) ?? "",
					textures: session.textures,
				}),
				turns
			);

			const mirrorTone = resolveMirrorTone(
				context.preferences?.mirrorTone,
				context.isPremium
			);

			const { entryType, opening, textures } = session;
			const timeOfDay = session.timeOfDay as string | undefined;
			const classifierPrompt = (shown?: Opening) =>
				buildClassifierPrompt(
					accumulatedInput,
					buildPatternSummary({
						isFirstSession: context.isFirstSession,
						mirrorTone,
						profile: context.profile,
						recentMetadata: context.recentMetadata,
						recentSessions: context.recentSessions,
					}),
					context.isFirstSession,
					entryType ?? "open_prompt",
					timeOfDay,
					textures,
					shown
				);

			const storedLevel = metadata.safeguardLevel ?? "none";
			const evidence = {
				country: context.country,
				recentMetadata: context.recentMetadata,
				storedLevel,
				words: accumulatedInput,
			};
			const moderation =
				addedText.length > 0
					? moderationCache
							.fetch(ctx, { text: accumulatedInput })
							.catch(() => MODERATION_UNAVAILABLE)
					: null;

			let unreadError: unknown;
			const [read, [episodic, exerciseSimilarity], moderationResult] =
				await Promise.all([
					moderation
						? readEntry(ctx, {
								evidence,
								moderation,
								opening,
								promptUnder: classifierPrompt,
							}).catch((error: unknown) => {
								unreadError = error;
								return null;
							})
						: Promise.resolve(null),
					context.isFirstSession
						? Promise.resolve<[EpisodicSearch, ExerciseSimilarity | undefined]>(
								[{ matches: [] }, undefined]
							)
						: embedSessionText(accumulatedInput).then((vector) =>
								Promise.all<
									[
										Promise<EpisodicSearch>,
										Promise<ExerciseSimilarity | undefined>,
									]
								>([
									recall(ctx, context.memory, {
										currentSessionId: args.sessionId,
										query: vector,
										text: accumulatedInput,
									}),
									addedText.length > 0
										? searchExercises(ctx, vector)
										: Promise.resolve(undefined),
								])
							),
					moderation,
				]);

			const reclassified =
				read && withoutOpeningWords(read, session.opening, accumulatedInput);
			const classification = reclassified ?? {
				followUpReason: undefined,
				granularLabel: metadata.granularLabel,
				intensity: metadata.intensity,
				primaryEmotion: metadata.primaryEmotion,
				primaryEmotionConfidence: metadata.primaryEmotionConfidence,
				requiresFollowUp: false,
				secondaryEmotion: metadata.secondaryEmotion,
				specificity: metadata.specificity,
				supportNeed: metadata.supportNeed ?? "none",
				temporalContext: metadata.temporalContext,
				thematicTags: metadata.thematicTags,
				userLanguageTags: metadata.userLanguageTags,
			};

			let safeguard: SafeguardResult | null = null;
			if (moderationResult && reclassified) {
				safeguard = evaluateSafeguard(
					classification,
					moderationResult,
					context.recentMetadata,
					context.country
				);
			} else if (moderationResult) {
				const unread = safeguardUnread({
					...evidence,
					error: unreadError,
					moderation: moderationResult,
				});
				if (!(unread || mayAnswerUnread(moderationResult))) {
					throw new EntryUnread(unreadError);
				}
				// Words nobody could read are no reason to lower the level the session has.
				const lowers =
					unread !== null &&
					!unread.shouldReject &&
					levelAbove(storedLevel, unread.level);
				safeguard = lowers ? null : unread;
			}
			const safeguardLevel = safeguard?.level ?? storedLevel;

			if (safeguard?.shouldReject) {
				await ctx.runMutation(internal.sessions.failSession, {
					errorCode: ERROR_CODES.safeguardRejected,
					errorMessage:
						safeguard.rejectionReason ?? ERROR_CODES.safeguardRejected,
					sessionId: args.sessionId,
				});
				await posthog.capture(ctx, {
					distinctId: session.emotionalProfileId,
					event: "mirror_content_rejected",
					properties: {
						rejectionReason:
							safeguard.rejectionReason ?? ERROR_CODES.safeguardRejected,
						turnNumber: args.turnNumber,
					},
				});
				return;
			}

			const corrections =
				safeguardLevel === "crisis"
					? []
					: await keepCorrections(ctx, await correctionRead(), {
							entryType: session.entryType,
							profileId: context.memory.profileId,
							safeguardLevel,
							sessionId: args.sessionId,
							words: addedText,
						});

			const isEscalation =
				session.escalationTriggered === true ||
				safeguard?.isEscalation === true;

			const patternSummary = buildArticulatorPatternSummary({
				isFirstSession: context.isFirstSession,
				recentMetadata: context.recentMetadata,
			});

			const recentMirrors = collectRecentMirrors(context.recentSessions);

			const scores = episodic.failed
				? {
						episodicScore: metadata.episodicScore,
						episodicTopScore: metadata.episodicTopScore,
					}
				: {
						episodicScore: episodic.score,
						episodicTopScore: episodic.topScore,
					};

			const respondingToClaimStrength = routeClaimStrength({
				atCap: args.turnNumber - 1 >= MAX_TURNS,
				confidence: metadata.primaryEmotionConfidence,
				entryType: session.entryType ?? "open_prompt",
				episodicScore: metadata.episodicScore,
				episodicTopScore: metadata.episodicTopScore,
				gapNamedThisSession: session.gapNamed === true,
				isEscalation: session.escalationTriggered === true,
				profileReachedToday: context.profileReachedToday,
				specificity: metadata.specificity,
				userFeedback: turns.find((t) => t.turnNumber === args.turnNumber - 1)
					?.userFeedback,
			});

			const claimStrength = routeClaimStrength({
				atCap: args.turnNumber >= MAX_TURNS,
				confidence: classification.primaryEmotionConfidence,
				entryType: session.entryType ?? "open_prompt",
				...scores,
				gapNamedThisSession: session.gapNamed === true,
				isEscalation,
				profileReachedToday: context.profileReachedToday,
				specificity: classification.specificity,
				userFeedback,
			});

			const articulatorPrompt = buildArticulatorPrompt({
				claimStrength,
				classification: {
					...classification,
					requiresFollowUp: false,
				},
				corrections,
				entryType: session.entryType ?? "open_prompt",
				episodicRecall: episodic.matches,
				existingMirror: session.mirrorText,
				freezeOccurred: session.freezeOccurred,
				inputDuration: session.inputDuration,
				intakeSignals: context.intakeSignals,
				isFirstSession: context.isFirstSession,
				mirrorTone,
				opening: session.opening,
				patternSummary,
				rawInput: accumulatedInput,
				recentMirrors,
				safeguardLevel,
				semanticProfile: context.semanticProfile,
				spaceName: context.preferences?.spaceName,
				textures: session.textures,
				turnCount: args.turnNumber,
				useAudioTags: context.isPremium,
				userFeedback,
				wasAtRisk: isEscalation,
				...(session.textures?.length
					? {
							writtenChars: writtenSoFar(
								{
									entryType: session.entryType,
									rawInput: (session.rawInput as string | undefined) ?? "",
								},
								turns
							),
							wroteLater: wroteInRefinement(turns),
						}
					: {}),
			});

			await ctx
				.runMutation(internal.sessions.setProcessingStage, {
					sessionId: args.sessionId,
					stage: memoryConnected({
						episodicScore: episodic.score,
						episodicTopScore: episodic.topScore,
					})
						? "connecting"
						: "writing",
				})
				.catch(() => {
					// Only the waiting copy's hint: a miss must never cost the mirror.
				});
			const anthropic = getAnthropicClient();

			let revisedMirrorText: string;
			try {
				const response = await anthropic.messages.create({
					max_tokens: 300,
					messages: [{ content: articulatorPrompt.user, role: "user" }],
					model: ARTICULATOR_MODEL,
					system: articulatorPrompt.system,
					thinking: thinkingOff(ARTICULATOR_MODEL),
				});

				revisedMirrorText = extractTextFromResponse(response).trim();
				if (!revisedMirrorText || hasMetaNarration(revisedMirrorText)) {
					revisedMirrorText = FALLBACK_MIRROR;
				}
			} catch {
				revisedMirrorText = FALLBACK_MIRROR;
			}

			const isFallback = revisedMirrorText === FALLBACK_MIRROR;
			const { ttsText, displayText } = applyAudioFence({
				isFallback,
				isPremium: context.isPremium,
				mirrorText: revisedMirrorText,
			});
			revisedMirrorText = displayText;

			await ctx.runMutation(internal.sessionTurns.deliverRevisedMirror, {
				modelVersion: ARTICULATOR_VERSION,
				revisedMirrorText,
				sessionId: args.sessionId,
				turnNumber: args.turnNumber,
			});

			await ctx.runMutation(internal.sessions.deliverMirror, {
				mirrorModelVersion: ARTICULATOR_VERSION,
				mirrorText: revisedMirrorText,
				sessionId: args.sessionId,
				toneUsed: mirrorTone,
				...(safeguard ? { safeguardLevel: safeguard.level } : {}),
				...(safeguard?.isEscalation
					? {
							escalationResources: safeguard.resourcesPresented,
							escalationTriggered: true,
						}
					: {}),
				...(claimStrength === "reaching" && !isFallback
					? { gapNamed: true }
					: {}),
				...(reclassified?.requiresFollowUp ? { requiresFollowUp: true } : {}),
				...(moderation ? { wordsUnread: reclassified === null } : {}),
			});

			await ctx.runMutation(internal.emotionalMetadata.replaceForRefinement, {
				classifierVersion: reclassified
					? CLASSIFIER_VERSION
					: metadata.classifierVersion,
				granularLabel: classification.granularLabel,
				intensity: classification.intensity,
				primaryEmotion: classification.primaryEmotion,
				primaryEmotionConfidence: classification.primaryEmotionConfidence,
				secondaryEmotion: classification.secondaryEmotion,
				sessionId: args.sessionId,
				specificity: classification.specificity,
				temporalContext: classification.temporalContext,
				thematicTags: classification.thematicTags,
				userLanguageTags: classification.userLanguageTags,
				...(episodic.failed
					? {}
					: {
							episodicMatchKeys: episodic.matches.map((m) => m.key),
							...(episodic.topScore === undefined
								? {}
								: { episodicTopScore: episodic.topScore }),
							...(episodic.score === undefined
								? {}
								: { episodicScore: episodic.score }),
						}),
				...(reclassified
					? {
							aiRequiresFollowUp: reclassified.requiresFollowUp,
							followUpReasonCode: reclassified.followUpReasonCode ?? "unknown",
							...(reclassified.followUpReason
								? { followUpReason: reclassified.followUpReason }
								: {}),
							...(reclassified.noFollowUpReason
								? { noFollowUpReason: reclassified.noFollowUpReason }
								: {}),
						}
					: {}),
				...(reclassified
					? {
							supportNeed: resolveSupportNeed(
								reclassified.supportNeed,
								safeguardLevel
							),
						}
					: {}),
				...(safeguard
					? {
							riskFlag: safeguard.riskFlag,
							safeguardLevel: safeguard.level,
							safeguardTrigger: safeguard.triggerType,
						}
					: {}),
			});

			if (addedText.length > 0) {
				await ctx.runMutation(internal.exercises.setExerciseSimilarity, {
					exerciseSimilarity,
					sessionId: args.sessionId,
				});
			}

			if (
				safeguard?.isEscalation &&
				safeguard.triggerType &&
				session.escalationTriggered !== true
			) {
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

			await posthog.capture(ctx, {
				distinctId: session.emotionalProfileId,
				event: "clarify_delivered",
				properties: {
					claimStrength,
					entryType: session.entryType ?? "open_prompt",
					escalationTriggered: isEscalation,
					hadAdditionalText: addedText.length > 0,
					isFirstSession: context.isFirstSession,
					reachAlreadySent: session.gapNamed === true,
					reclassified: reclassified !== null,
					respondingToClaimStrength,
					safeguardLevel,
					sessionId: args.sessionId,
					specificity: classification.specificity,
					turnNumber: args.turnNumber,
					usedFallback: revisedMirrorText === FALLBACK_MIRROR,
					userFeedback: userFeedback ?? "not_quite",
				},
			});

			await scheduleMirrorAudio(ctx, {
				isFallback,
				isPremium: context.isPremium,
				replaceExisting: true,
				sessionId: args.sessionId,
				tone: mirrorTone,
				ttsText,
				voice: context.preferences?.voice as string | undefined,
			});
		} catch (error) {
			const errorMessage =
				error instanceof Error
					? error.message
					: "Unknown error during clarification";

			const unread = error instanceof EntryUnread;
			await ctx.runMutation(internal.sessions.failSession, {
				errorCode: unread ? ERROR_CODES.entryUnread : undefined,
				errorMessage,
				sessionId: args.sessionId,
			});
			await posthog.capture(ctx, {
				distinctId: session?.emotionalProfileId ?? (args.sessionId as string),
				event: "clarify_failed",
				properties: {
					errorType:
						error instanceof Error &&
						error.message.includes("No classification")
							? "missing_metadata"
							: "unknown",
					turnNumber: args.turnNumber,
				},
			});
		}
	},
	returns: v.null(),
});
