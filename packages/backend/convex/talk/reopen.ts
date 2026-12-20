import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { requireSessionOwnership } from "../lib/auth";
import { hasPremium } from "../lib/premium";
import { talkGreeting, talkSetup } from "./companion";
import { renderEarlier } from "./memory";
import { reserveTalk } from "./openings";
import { talkPreload } from "./remember";
import { limitTalkStart, MAX_TALK_LINES, TALK_IDLE_MS } from "./session";

export const start = internalMutation({
	args: {
		secret: v.string(),
		sessionId: v.id("sessions"),
		startedAt: v.number(),
	},
	handler: async (ctx, { sessionId, startedAt, secret }) => {
		const { profile, session } = await requireSessionOwnership(ctx, sessionId);
		if (session.entryType !== "talk" || session.state !== "mirror_delivered") {
			throw new ConvexError({ code: "not_reopenable" });
		}
		const plus = await hasPremium(ctx, profile);
		await limitTalkStart(ctx, profile._id, plus);
		const { ceilingS, talkKey } = await reserveTalk(
			ctx,
			profile._id,
			sessionId,
			{
				reopen: true,
				secret,
				startedAt,
			}
		);
		const lines = await ctx.db
			.query("talk_turns")
			.withIndex("by_session_and_seq", (q) => q.eq("sessionId", sessionId))
			.take(MAX_TALK_LINES);
		const now = Date.now();
		const { generation, talkMemory, recall } = await talkPreload(
			ctx,
			profile,
			now,
			{
				exclude: sessionId,
			}
		);
		const setup = await talkSetup(ctx, profile._id, plus);
		await ctx.db.patch("sessions", sessionId, {
			state: "initiated",
			talkFromSeq: (lines.at(-1)?.seq ?? -1) + 1,
			talkKey,
			...setup.session,
			...(session.companionName
				? { companionName: session.companionName }
				: {}),
			askPersonName: false,
			talkMemory: [talkMemory, renderEarlier(lines)].join("\n\n"),
			talkMemoryGeneration: generation,
			...(recall ? { talkRecall: { lines: [], surfaced: [] } } : {}),
			updatedAt: now,
		});
		await ctx.scheduler.runAfter(
			TALK_IDLE_MS,
			internal.talk.session.finalizeIfIdle,
			{ sessionId, talkKey }
		);
		return {
			ceilingS,
			firstMessage: talkGreeting(
				session.companionName ?? setup.session.companionName,
				{ reopen: true }
			),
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
