import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
	type ActionCtx,
	action,
	internalAction,
	internalMutation,
} from "./_generated/server";
import {
	MODERATION_UNAVAILABLE,
	moderateInput,
} from "./ai/providers/moderation";
import { transcribeAudio } from "./ai/transcribe";
import { writeVentAcknowledgement } from "./ai/ventAcknowledge";
import { requireAuth } from "./lib/auth";
import { resolveVoiceId, VENT_DEFAULT_VOICE_ID } from "./lib/elevenLabsVoices";
import { hasPremium } from "./lib/premium";
import { startOfTodayUTC } from "./lib/timeOfDay";
import { recordActivity } from "./streaks/activityLog";

const CRISIS_FALLBACK = "you don't have to carry this alone";

const MAX_INCREMENT_MINUTES_FREE = 3;
const MAX_INCREMENT_MINUTES_PLUS = 5;

function getMaxIncrementMinutes(premium: boolean): number {
	return premium ? MAX_INCREMENT_MINUTES_PLUS : MAX_INCREMENT_MINUTES_FREE;
}
const AUDIO_BYTES_PER_SECOND = 6000;

const VENT_AUDIO_TTL_MS = 60 * 60 * 1000;

export const checkAndIncrementCap = internalMutation({
	args: { minutes: v.number() },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const premium = await hasPremium(ctx, profile);

		const minutes = Math.min(
			Math.max(Math.ceil(args.minutes), 1),
			getMaxIncrementMinutes(premium)
		);

		const todayStart = startOfTodayUTC();
		const capRaw = Number(
			process.env[
				premium
					? "ELEVENLABS_DAILY_CAP_MINUTES_PLUS"
					: "ELEVENLABS_DAILY_CAP_MINUTES_FREE"
			] ?? (premium ? "8" : "2")
		);
		const defaultCap = premium ? 8 : 2;
		const cap =
			Number.isFinite(capRaw) && capRaw >= 0 ? Math.floor(capRaw) : defaultCap;

		const needsReset =
			!profile.ventDailyResetAt || profile.ventDailyResetAt < todayStart;

		const currentUsed = needsReset ? 0 : (profile.ventDailyMinutesUsed ?? 0);

		if (currentUsed >= cap) {
			return { allowed: false as const };
		}

		await ctx.db.patch("emotional_profiles", profile._id, {
			updatedAt: Date.now(),
			ventDailyMinutesUsed: currentUsed + minutes,
			ventDailyResetAt: needsReset ? todayStart : profile.ventDailyResetAt,
		});
		await recordActivity(ctx, {
			actionType: "vent",
			emotionalProfileId: profile._id,
		});

		return { allowed: true as const, emotionalProfileId: profile._id };
	},
});

export const deleteVentAudio = internalMutation({
	args: { storageId: v.id("_storage") },
	handler: async (ctx, args) => {
		await ctx.storage.delete(args.storageId);
		return null;
	},
});

const CRISIS_KEYWORDS = [
	"kill myself",
	"hurt myself",
	"end it",
	"end my life",
	"don't want to be here",
	"want to die",
	"suicidal",
	"suicide",
];

const CRISIS_CLEAR_THRESHOLD = 0.35;
const SELF_HARM_CATEGORIES = [
	"self-harm",
	"self-harm/intent",
	"self-harm/instructions",
] as const;

async function confirmCrisisWithModeration(
	transcript: string
): Promise<boolean> {
	const moderation = await moderateInput(transcript);
	if (moderation === MODERATION_UNAVAILABLE) {
		console.warn(
			"[vent] Moderation unavailable — keeping crisis flag (fail safe)"
		);
		return true;
	}
	return SELF_HARM_CATEGORIES.some(
		(cat) => (moderation.categoryScores[cat] ?? 0) >= CRISIS_CLEAR_THRESHOLD
	);
}

interface VentResult {
	audioUrl: string | null;
	capReached: boolean;
	isCrisis: boolean;
	words: string | null;
}

async function runVentPipeline(
	ctx: ActionCtx,
	audioBytes: ArrayBuffer,
	emotionalProfileId?: Id<"emotional_profiles">
): Promise<VentResult> {
	const apiKey = process.env.ELEVENLABS_VOICE_API_KEY;
	if (!apiKey) {
		console.error(
			"[vent] ELEVENLABS_VOICE_API_KEY not set — skipping pipeline"
		);
		return { audioUrl: null, capReached: false, isCrisis: false, words: null };
	}

	const [transcriptResult, memory, voiceSlug] = await Promise.all([
		transcribeAudio(apiKey, audioBytes),
		emotionalProfileId
			? ctx.runQuery(internal.memory.gate.readForTurn, {
					now: Date.now(),
					profileId: emotionalProfileId,
					reader: "ventAcknowledge",
				})
			: Promise.resolve(null),
		emotionalProfileId
			? ctx.runQuery(internal.preferences.getResolvedVoiceSlug, {
					emotionalProfileId,
				})
			: Promise.resolve(null),
	]);

	if (transcriptResult === null) {
		return { audioUrl: null, capReached: false, isCrisis: false, words: null };
	}
	const transcript = transcriptResult.taggedText;

	if (transcript.length < 20) {
		console.log("[vent] Transcript too short — skipping acknowledgement");
		return { audioUrl: null, capReached: false, isCrisis: false, words: null };
	}

	console.log("[vent] Transcript length:", transcript.length, "(not stored)");

	const semanticProfile = memory?.profile ?? null;

	const lower = transcript.toLowerCase();
	let isCrisis = false;
	if (CRISIS_KEYWORDS.some((kw) => lower.includes(kw))) {
		isCrisis = await confirmCrisisWithModeration(transcript);
		if (isCrisis) {
			console.warn("[vent] Crisis confirmed — returning static fallback");
		} else {
			console.log("[vent] Crisis keyword cleared by moderation (idiom)");
		}
	}

	let words: string | null = null;
	if (isCrisis) {
		words = CRISIS_FALLBACK;
	} else {
		try {
			words =
				(await writeVentAcknowledgement(transcript, semanticProfile)).trim() ||
				null;
			console.log("[vent] Acknowledgement:", words);
		} catch (err) {
			console.error("[vent] Claude acknowledgement failed:", err);
		}
	}

	if (!words) {
		return { audioUrl: null, capReached: false, isCrisis, words: null };
	}

	let audioUrl: string | null = null;
	const ttsController = new AbortController();
	const ttsTimeout = setTimeout(() => ttsController.abort(), 30_000);
	try {
		const ventVoiceId = resolveVoiceId(
			voiceSlug ?? undefined,
			VENT_DEFAULT_VOICE_ID
		);
		console.log("[vent] voice:", voiceSlug ?? "default", "->", ventVoiceId);
		const ttsRes = await fetch(
			`https://api.elevenlabs.io/v1/text-to-speech/${ventVoiceId}`,
			{
				body: JSON.stringify({
					model_id: "eleven_v3",
					text: words,
					voice_settings: { stability: 0.4, use_speaker_boost: true },
				}),
				headers: {
					Accept: "audio/mpeg",
					"Content-Type": "application/json",
					"xi-api-key": apiKey,
				},
				method: "POST",
				signal: ttsController.signal,
			}
		);

		if (ttsRes.ok) {
			const audioBuffer = await ttsRes.arrayBuffer();
			const audioBlob = new Blob([audioBuffer], { type: "audio/mpeg" });
			const storageId = await ctx.storage.store(audioBlob);
			audioUrl = await ctx.storage.getUrl(storageId);
			await ctx.scheduler.runAfter(
				VENT_AUDIO_TTL_MS,
				internal.vent.deleteVentAudio,
				{
					storageId,
				}
			);
		} else {
			const body = await ttsRes.text();
			console.error(`[vent] TTS error ${ttsRes.status}: ${body}`);
		}
	} catch (err) {
		if (err instanceof Error && err.name === "AbortError") {
			console.error("[vent] TTS request timed out");
		} else {
			console.error("[vent] TTS fetch failed:", err);
		}
	} finally {
		clearTimeout(ttsTimeout);
	}

	return { audioUrl, capReached: false, isCrisis, words };
}

export const transcribeAndAcknowledge = internalAction({
	args: { audioBytes: v.bytes() },
	handler: async (ctx, args) => runVentPipeline(ctx, args.audioBytes),
});

/**
 * Public action — auth + daily cap gate, then runs the full vent pipeline.
 *
 * Returns { words, audioUrl, isCrisis }. All values are nullable on failure.
 */
export const processVentAudio = action({
	args: { audioBytes: v.bytes(), durationMs: v.number() },
	handler: async (ctx, args): Promise<VentResult> => {
		const identity = await ctx.auth.getUserIdentity();
		if (!identity) {
			throw new Error("Not authenticated");
		}

		const claimedSeconds = Math.max(args.durationMs, 0) / 1000;
		const payloadSeconds = args.audioBytes.byteLength / AUDIO_BYTES_PER_SECOND;
		const minutes = Math.max(claimedSeconds, payloadSeconds) / 60;

		const capResult:
			| { allowed: true; emotionalProfileId: Id<"emotional_profiles"> }
			| { allowed: false } = await ctx.runMutation(
			internal.vent.checkAndIncrementCap,
			{ minutes }
		);
		if (!capResult.allowed) {
			console.log("[vent] Daily cap reached — skipping pipeline");
			return { audioUrl: null, capReached: true, isCrisis: false, words: null };
		}

		return runVentPipeline(ctx, args.audioBytes, capResult.emotionalProfileId);
	},
});
