import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { hold, refill, releaseHold } from "../credits/credits";
import { TALK_MIN_TO_START } from "../lib/shared";
import { mintTalkKey, REOPEN_CEILING_MS, TALK_CEILING_MS } from "./clock";

const TALK_CEILING_S = TALK_CEILING_MS / 1000;
const REOPEN_CEILING_S = REOPEN_CEILING_MS / 1000;

const chargesOf = (ctx: QueryCtx, sessionId: Id<"sessions">) =>
	ctx.db
		.query("talk_charges")
		.withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
		.take(10);

export async function reserveTalk(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	sessionId: Id<"sessions">,
	key: { startedAt: number; secret: string; reopen?: boolean }
) {
	const now = Date.now();
	const { total: balance } = await refill(ctx, profileId, now);
	if (balance < TALK_MIN_TO_START) {
		throw new ConvexError({ code: "talk_time_used" });
	}
	const ceilingS = Math.min(
		key.reopen ? REOPEN_CEILING_S : TALK_CEILING_S,
		balance
	);
	const talkKey = mintTalkKey(key.startedAt, ceilingS, key.secret, key.reopen);
	await hold(ctx, { amount: ceilingS, now, profileId, sessionId, talkKey });
	return { ceilingS, talkKey };
}

export async function markEnded(
	ctx: MutationCtx,
	sessionId: Id<"sessions">,
	now: number
) {
	for (const row of await chargesOf(ctx, sessionId)) {
		if (row.endedAt === undefined) {
			await ctx.db.patch("talk_charges", row._id, { endedAt: now });
		}
	}
}

export async function releaseUnconnected(
	ctx: MutationCtx,
	session: Doc<"sessions">
) {
	const row = (await chargesOf(ctx, session._id)).find((r) =>
		r.talkKey
			? r.talkKey === session.talkKey
			: !session.elevenLabsConversationId
	);
	if (!row) {
		return;
	}
	const attached =
		row.talkKey &&
		(await conversationsOf(ctx, session._id)).some(
			(c) => c.talkKey === row.talkKey
		);
	if (!attached) {
		await releaseHold(ctx, row, Date.now());
	}
}

export async function hasConnected(ctx: QueryCtx, row: Doc<"talk_charges">) {
	if (row.talkKey) {
		return (await conversationsOf(ctx, row.sessionId)).some(
			(c) => c.talkKey === row.talkKey
		);
	}
	const session = await ctx.db.get("sessions", row.sessionId);
	return Boolean(session?.elevenLabsConversationId);
}

export const conversationsOf = (ctx: QueryCtx, sessionId: Id<"sessions">) =>
	ctx.db
		.query("talk_conversations")
		.withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
		.take(20);

export async function attachTo(
	ctx: MutationCtx,
	session: Doc<"sessions">,
	talkKey: string,
	conversationId: string
) {
	if (
		(await conversationsOf(ctx, session._id)).some((c) => c.talkKey === talkKey)
	) {
		return;
	}
	await ctx.db.insert("talk_conversations", {
		conversationId,
		sessionId: session._id,
		talkKey,
	});
	if (!session.elevenLabsConversationId) {
		await ctx.db.patch("sessions", session._id, {
			elevenLabsConversationId: conversationId,
		});
	}
}

export async function chargeFor(
	ctx: QueryCtx,
	conversationId: string,
	talk: { sessionId: string; talkKey: string } | undefined
): Promise<{
	session: Doc<"sessions">;
	row: Doc<"talk_charges"> | undefined;
} | null> {
	const byId = talk && ctx.db.normalizeId("sessions", talk.sessionId);
	const echoed = byId ? await ctx.db.get("sessions", byId) : null;
	if (echoed && talk) {
		const rows = await chargesOf(ctx, echoed._id);
		const own = rows.find((r) => r.talkKey === talk.talkKey);
		if (own) {
			return { row: own, session: echoed };
		}
		if (echoed.talkKey === talk.talkKey) {
			return { row: rows.find((r) => !r.talkKey), session: echoed };
		}
	}
	const mapped = await ctx.db
		.query("talk_conversations")
		.withIndex("by_providerDeletedAt_and_conversationId", (q) =>
			q.eq("providerDeletedAt", undefined).eq("conversationId", conversationId)
		)
		.first();
	const session = mapped
		? await ctx.db.get("sessions", mapped.sessionId)
		: await ctx.db
				.query("sessions")
				.withIndex("by_providerDeletedAt_and_elevenLabsConversationId", (q) =>
					q
						.eq("providerDeletedAt", undefined)
						.eq("elevenLabsConversationId", conversationId)
				)
				.first();
	if (!session) {
		return null;
	}
	const rows = await chargesOf(ctx, session._id);
	return {
		row: rows.find((r) => (mapped ? r.talkKey === mapped.talkKey : !r.talkKey)),
		session,
	};
}
