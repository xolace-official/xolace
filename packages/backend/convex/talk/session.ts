import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	mutation,
} from "../_generated/server";
import { patternRisk, type TalkPeak } from "../ai/safeguard";
import { checkInForTalk } from "../followUps/nextStep";
import { requireAuth, requireSessionOwnership } from "../lib/auth";
import { hasPremium } from "../lib/premium";
import { rateLimiter, SESSION_INITIATE_LIMITS_PLUS } from "../lib/rateLimits";
import { getDayOfWeek, getTimeOfDay } from "../lib/timeOfDay";
import { MAX_TURNS } from "../sessionTurns";
import { afterTalkIssues } from "./check";
import {
	markNameAsked,
	nameQuestionSaid,
	talkGreeting,
	talkSetup,
} from "./companion";
import { renderCheckIn } from "./memory";
import {
	attachTo,
	markEnded,
	releaseUnconnected,
	reserveTalk,
} from "./openings";
import { talkPreload } from "./remember";
import { personText } from "./transcript";

// Our endpoint ends a silent talk at about 60 s (#597), so a talk with no new
// line for this long is over: cut off, or ended without the client telling us (#588).
export const TALK_IDLE_MS = 5 * 60 * 1000;
// Far past a 15-min talk plus a 5-min "Say more".
export const MAX_TALK_LINES = 1000;

/**
 * Every opening (a talk, or a "Say more" reopening) mints an ElevenLabs
 * token before anything connects, and one that never connects refunds its
 * credits in full, so openings are rate limited. With Plus they spend the
 * same initiate budget as a typed Plus session; a free user's spend their own
 * `talkStart` bucket, so a talk doesn't use up the typed-session taste (#967).
 * (Override spread as in sessions.initiate: the named limit's type doesn't list `config`.)
 */
export const limitTalkStart = (
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	plus: boolean
) =>
	plus
		? rateLimiter.limit(ctx, "sessionInitiate", {
				key: profileId,
				throws: true,
				...{ config: SESSION_INITIATE_LIMITS_PLUS },
			})
		: rateLimiter.limit(ctx, "talkStart", { key: profileId, throws: true });

/**
 * A talk is a session (#592), created for the signed-in person at talk start.
 * Credits gate it, not Plus (#967): `reserveTalk` throws `talk_time_used`
 * under the minimum. Plus-only options inside it (the custom voice) keep
 * their check in `talkSetup`.
 */
export const start = internalMutation({
	args: {
		// The check-in it was opened from (#1108): the talk starts knowing
		// what it asked and what they answered.
		checkIn: v.optional(v.id("follow_up_cards")),
		secret: v.string(),
		startedAt: v.number(),
	},
	handler: async (ctx, { checkIn, startedAt, secret }) => {
		const { profile } = await requireAuth(ctx);
		const plus = await hasPremium(ctx, profile);
		await limitTalkStart(ctx, profile._id, plus);
		const now = Date.now();
		const sessionId = await ctx.db.insert("sessions", {
			createdAt: now,
			emotionalProfileId: profile._id,
			entryType: "talk",
			kept: true,
			state: "initiated",
			updatedAt: now,
		});
		// Throws `talk_time_used` under the minimum, rolling the session back.
		const { ceilingS, talkKey } = await reserveTalk(
			ctx,
			profile._id,
			sessionId,
			{ secret, startedAt }
		);
		const { generation, talkMemory, recall } = await talkPreload(
			ctx,
			profile,
			now
		);
		const fromCheckIn = checkIn
			? await checkInForTalk(ctx, profile._id, checkIn, now)
			: null;
		// Kept with its card, so each turn can leave it out once it is no
		// longer theirs to hear (`forTurn`).
		const talkCheckIn =
			checkIn && fromCheckIn
				? { cardId: checkIn, text: renderCheckIn(fromCheckIn) }
				: null;
		const opening = await historyOpening(ctx, profile._id, now);
		const setup = await talkSetup(ctx, profile._id, plus);
		await ctx.db.patch("sessions", sessionId, {
			talkKey,
			...setup.session,
			talkMemory: talkCheckIn
				? [talkMemory, talkCheckIn.text].join("\n\n")
				: talkMemory,
			...(talkCheckIn ? { talkCheckIn } : {}),
			talkMemoryGeneration: generation,
			...(recall ? { talkRecall: { lines: [], surfaced: [] } } : {}),
			...(opening ? { talkSafety: opening } : {}),
		});
		// A talk that never serves a turn still gets closed.
		await ctx.scheduler.runAfter(
			TALK_IDLE_MS,
			internal.talk.session.finalizeIfIdle,
			{ sessionId, talkKey }
		);
		return {
			ceilingS,
			firstMessage: talkGreeting(setup.session.companionName, {
				askName: setup.session.askPersonName
					? setup.session.personName
					: undefined,
			}),
			sessionId,
			speed: setup.speed,
			talkKey,
			voiceId: setup.voiceId,
		};
	},
	returns: v.object({
		ceilingS: v.number(),
		firstMessage: v.string(),
		sessionId: v.id("sessions"),
		speed: v.number(),
		talkKey: v.string(),
		voiceId: v.string(),
	}),
});

/**
 * Pattern escalation at talk start (#599): 3+ of the last 5 sessions flagged
 * opens the talk in the elevated safety skill, help button showing. A
 * precaution, never mentioned to them, and never the session's level alone.
 */
async function historyOpening(
	ctx: MutationCtx,
	profileId: Doc<"sessions">["emotionalProfileId"],
	now: number
): Promise<TalkPeak | null> {
	const recent = await ctx.db
		.query("emotional_metadata")
		.withIndex("by_profile_theme", (q) => q.eq("emotionalProfileId", profileId))
		.order("desc")
		.take(5);
	const { riskCount, windowCount } = patternRisk(recent, now);
	if (riskCount < 3) {
		return null;
	}
	return {
		fromHistory: true,
		level: "elevated",
		triggerConfidence: riskCount / windowCount,
		triggerEvidence: `Pattern: ${riskCount} of last ${windowCount} sessions within 48 hours had risk flags.`,
		triggerType: "pattern_escalation",
	};
}

/**
 * One check per opening, scheduled at its start: it reschedules itself for
 * the rest of the idle window while lines keep coming. `talkKey` ends the
 * chain once a "Say more" reopening (#604) started its own; checks scheduled
 * before it existed carry none.
 */
export const finalizeIfIdle = internalMutation({
	args: { sessionId: v.id("sessions"), talkKey: v.optional(v.string()) },
	handler: async (ctx, { sessionId, talkKey }) => {
		const session = await ctx.db.get("sessions", sessionId);
		if (
			!session ||
			session.entryType !== "talk" ||
			session.state !== "initiated"
		) {
			return null;
		}
		if (talkKey && talkKey !== session.talkKey) {
			return null;
		}
		const left = TALK_IDLE_MS - (Date.now() - session.updatedAt);
		if (left > 1000) {
			await ctx.scheduler.runAfter(left, internal.talk.session.finalizeIfIdle, {
				sessionId,
				talkKey: session.talkKey,
			});
			return null;
		}
		await finalizeTalk(ctx, session);
		return null;
	},
	returns: v.null(),
});

/** live.start's token request failed: the talk never begins. */
export const abandon = internalMutation({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, { sessionId }) => {
		const session = await ctx.db.get("sessions", sessionId);
		if (session) {
			await finalizeTalk(ctx, session);
		}
		return null;
	},
	returns: v.null(),
});

/**
 * The client's report once connected; the webhook deletes it on their side
 * (#595). A "Say more" reopening is a conversation of its own (#604).
 */
export const attachConversation = mutation({
	args: { conversationId: v.string(), sessionId: v.id("sessions") },
	handler: async (ctx, args) => {
		const { session } = await requireSessionOwnership(ctx, args.sessionId);
		if (session.entryType !== "talk" || args.conversationId.length > 200) {
			throw new ConvexError({ code: "not_a_talk" });
		}
		// Once per opening (a short talk can close before this lands): the ids
		// we later DELETE must stay the talk's own.
		if (session.talkKey) {
			await attachTo(ctx, session, session.talkKey, args.conversationId);
		}
		return null;
	},
	returns: v.null(),
});

/**
 * The person ended the talk, or the companion did (end_call). True when a
 * mirror is on its way: the client moves to the processing → mirror screens.
 * `mirrorLater`: they chose "Just end", not the mirror now. It's still made, and
 * goes to their timeline (sessions.closeMirrorLater); nothing opens on home.
 * A talk already closed (its disconnect landed first) is flagged all the same.
 */
export const end = mutation({
	args: { mirrorLater: v.optional(v.boolean()), sessionId: v.id("sessions") },
	handler: async (ctx, { mirrorLater, sessionId }) => {
		const { session } = await requireSessionOwnership(ctx, sessionId);
		if (session.entryType !== "talk") {
			throw new ConvexError({ code: "not_a_talk" });
		}
		const state = await finalizeTalk(ctx, session);
		if (state === "abandoned") {
			return false;
		}
		if (mirrorLater) {
			await ctx.db.patch("sessions", sessionId, { talkMirrorLater: true });
			// Already delivered: a reopening with nothing new, or a mirror that beat this call.
			if (state === "mirror_delivered") {
				await ctx.scheduler.runAfter(0, internal.sessions.closeMirrorLater, {
					sessionId,
				});
			}
		}
		return true;
	},
	returns: v.boolean(),
});

/**
 * "Just end", kept before the client hangs up: if its `end` call never lands,
 * the idle check closes the talk with the choice still on it, and the mirror
 * still goes to the timeline, not home. Only for a talk still open; once
 * closed, `end` with `mirrorLater` handles it.
 */
export const markMirrorLater = mutation({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, { sessionId }) => {
		const { session } = await requireSessionOwnership(ctx, sessionId);
		if (session.entryType !== "talk") {
			throw new ConvexError({ code: "not_a_talk" });
		}
		if (session.state === "initiated") {
			await ctx.db.patch("sessions", sessionId, { talkMirrorLater: true });
		}
		return null;
	},
	returns: v.null(),
});

// The talk's copy of what it knew of the person ends with the talk.
const FORGET = {
	talkCheckIn: undefined,
	talkMemory: undefined,
	talkMemoryGeneration: undefined,
	talkRecall: undefined,
};

/**
 * The one way a talk closes, however it ended (#588). The person's lines go
 * through the typed pipeline; with nothing said there's no mirror, and the
 * abandoned-session sweep removes the session with its transcript. A
 * reopening (#604) remakes the mirror from the whole thread, or, with
 * nothing new said, goes back to the mirror it had.
 * Idempotent: anything past `initiated` is already closed.
 */
export async function finalizeTalk(
	ctx: MutationCtx,
	session: Doc<"sessions">
): Promise<Doc<"sessions">["state"]> {
	if (session.entryType !== "talk" || session.state !== "initiated") {
		return session.state;
	}

	const lines = await ctx.db
		.query("talk_turns")
		.withIndex("by_session_and_seq", (q) => q.eq("sessionId", session._id))
		.take(MAX_TALK_LINES);
	const rawText = personText(lines);
	const now = Date.now();
	await markEnded(ctx, session._id, now);

	const { talkFromSeq } = session;
	if (talkFromSeq !== undefined) {
		const reopened = lines.filter((l) => l.seq >= talkFromSeq);
		if (!personText(reopened)) {
			// Nothing was added: the thread stays as its mirror saw it.
			for (const l of reopened) {
				await ctx.db.delete("talk_turns", l._id);
			}
			await ctx.db.patch("sessions", session._id, {
				state: "mirror_delivered",
				updatedAt: now,
				...FORGET,
			});
			await releaseUnconnected(ctx, session);
			return "mirror_delivered";
		}
		// The old mirror's audio would be kept over the new mirror's (generation skips when one exists).
		if (session.mirrorAudioStorageId) {
			await ctx.storage.delete(session.mirrorAudioStorageId);
			await ctx.db.patch("sessions", session._id, {
				mirrorAudioStorageId: undefined,
			});
		}
		// The old mirror's refinement turns would cap the new one's action row.
		const turns = await ctx.db
			.query("session_turns")
			.withIndex("by_session", (q) => q.eq("sessionId", session._id))
			.take(MAX_TURNS + 1);
		for (const t of turns) {
			await ctx.db.delete("session_turns", t._id);
		}
	}

	// The typed minimum is any words at all (the "Let it out" gate).
	if (!rawText) {
		await ctx.db.patch("sessions", session._id, {
			state: "abandoned",
			updatedAt: now,
			...FORGET,
		});
		await releaseUnconnected(ctx, session);
		return "abandoned";
	}

	// Asked once it was really said, answered or not (#602). An answer saves
	// it already (set_person_name).
	if (session.askPersonName && nameQuestionSaid(lines, session.personName)) {
		await markNameAsked(ctx, session.emotionalProfileId);
	}

	// Like submitInput, minus inputDuration/freeze: those read typing behavior.
	const startedAt = new Date(session.createdAt);
	// The whole thread, a reopening's earlier lines too: a remade mirror is checked afresh (#606).
	const issues = afterTalkIssues(lines, session.talkSafety);
	await ctx.db.patch("sessions", session._id, {
		// Decided again when the remade session closes.
		followUpDecidedBy: undefined,
		// deliverMirror only raises these; a remade mirror starts from none.
		// escalationTriggered stays: escalation is sticky (see clarify).
		gapNamed: undefined,
		processingStage: undefined,
		rawInput: rawText,
		rawInputLength: rawText.length,
		requiresFollowUp: undefined,
		state: "processing",
		...FORGET,
		...(issues.length
			? { talkFlaggedAt: now, talkFlags: issues }
			: { talkFlaggedAt: undefined, talkFlags: undefined }),
		dayOfWeek: getDayOfWeek(startedAt),
		timeOfDay: getTimeOfDay(startedAt),
		updatedAt: now,
	});
	await ctx.scheduler.runAfter(0, internal.ai.process.generateMirror, {
		rawText,
		sessionId: session._id,
	});
	return "processing";
}
