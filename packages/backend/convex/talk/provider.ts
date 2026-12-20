import { v } from "convex/values";
import { internal } from "../_generated/api";
import {
	httpAction,
	internalAction,
	internalMutation,
	internalQuery,
	type QueryCtx,
} from "../_generated/server";
import { timingSafeEqual } from "../lib/timingSafeEqual";

// ElevenLabs' own SDK tolerance for the signed timestamp.
const SIGNATURE_TOLERANCE_S = 30 * 60;
const SWEEP_AFTER_MS = 60 * 60 * 1000;
const SWEEP_BATCH = 100;
const PURGE_DELETE_ATTEMPTS = 10;

/** `ElevenLabs-Signature: t=<unix s>,v0=<hex HMAC-SHA256 of "t.body">`. */
async function verifySignature(
	rawBody: string,
	header: string | null
): Promise<boolean> {
	const secret = process.env.ELEVENLABS_WEBHOOK_SECRET;
	if (!(secret && header)) {
		return false;
	}
	const parts = Object.fromEntries(
		header.split(",").map((p) => p.split("=", 2))
	);
	const t = Number(parts.t);
	if (
		!(parts.v0 && Number.isFinite(t)) ||
		Math.abs(Date.now() / 1000 - t) > SIGNATURE_TOLERANCE_S
	) {
		return false;
	}
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(secret),
		{ hash: "SHA-256", name: "HMAC" },
		false,
		["sign"]
	);
	const digest = await crypto.subtle.sign(
		"HMAC",
		key,
		new TextEncoder().encode(`${t}.${rawBody}`)
	);
	const hex = Array.from(new Uint8Array(digest), (b) =>
		b.toString(16).padStart(2, "0")
	).join("");
	return timingSafeEqual(hex, parts.v0);
}

/** True once their copy is gone: deleted now, or already (404). */
async function deleteConversation(conversationId: string): Promise<boolean> {
	const apiKey = process.env.ELEVENLABS_AGENTS_API_KEY;
	if (!apiKey) {
		console.error("[talk] provider delete: ELEVENLABS_AGENTS_API_KEY not set");
		return false;
	}
	try {
		const res = await fetch(
			`https://api.elevenlabs.io/v1/convai/conversations/${encodeURIComponent(conversationId)}`,
			{ headers: { "xi-api-key": apiKey }, method: "DELETE" }
		);
		if (res.ok || res.status === 404) {
			return true;
		}
		console.error(
			"[talk] provider delete failed",
			res.status,
			await res.text()
		);
	} catch (err) {
		console.error("[talk] provider delete request failed", err);
	}
	return false;
}

/** Past signature checks, always 200: a failed DELETE is the sweeper's to retry. */
export const postCallWebhook = httpAction(async (ctx, request) => {
	const rawBody = await request.text();
	if (
		!(await verifySignature(
			rawBody,
			request.headers.get("ElevenLabs-Signature")
		))
	) {
		return new Response("invalid signature", { status: 401 });
	}
	let event: {
		type?: unknown;
		data?: {
			conversation_id?: unknown;
			metadata?: { call_duration_secs?: unknown };
			conversation_initiation_client_data?: {
				custom_llm_extra_body?: { sessionId?: unknown; talkKey?: unknown };
			};
		};
	};
	try {
		event = JSON.parse(rawBody);
	} catch {
		return new Response(null, { status: 200 });
	}
	const conversationId = event.data?.conversation_id;
	if (
		event.type !== "post_call_transcription" ||
		typeof conversationId !== "string"
	) {
		return new Response(null, { status: 200 });
	}
	const durationS = event.data?.metadata?.call_duration_secs;
	if (typeof durationS === "number") {
		const extra =
			event.data?.conversation_initiation_client_data?.custom_llm_extra_body;
		const talk =
			typeof extra?.sessionId === "string" && typeof extra.talkKey === "string"
				? { sessionId: extra.sessionId, talkKey: extra.talkKey }
				: undefined;
		await ctx.runMutation(internal.talk.time.settle, {
			conversationId,
			durationS,
			talk,
		});
	}
	if (
		!(await ctx.runQuery(internal.talk.provider.isPending, { conversationId }))
	) {
		return new Response(null, { status: 200 });
	}
	if (await deleteConversation(conversationId)) {
		await ctx.runMutation(internal.talk.provider.markProviderDeleted, {
			conversationIds: [conversationId],
		});
	}
	return new Response(null, { status: 200 });
});

function pendingSessions(ctx: QueryCtx, conversationId: string) {
	return ctx.db
		.query("sessions")
		.withIndex("by_providerDeletedAt_and_elevenLabsConversationId", (q) =>
			q
				.eq("providerDeletedAt", undefined)
				.eq("elevenLabsConversationId", conversationId)
		);
}

function pendingConversations(ctx: QueryCtx, conversationId: string) {
	return ctx.db
		.query("talk_conversations")
		.withIndex("by_providerDeletedAt_and_conversationId", (q) =>
			q.eq("providerDeletedAt", undefined).eq("conversationId", conversationId)
		);
}

export const isPending = internalQuery({
	args: { conversationId: v.string() },
	handler: async (ctx, { conversationId }) =>
		(await pendingSessions(ctx, conversationId).first()) !== null ||
		(await pendingConversations(ctx, conversationId).first()) !== null,
	returns: v.boolean(),
});

export const markProviderDeleted = internalMutation({
	args: { conversationIds: v.array(v.string()) },
	handler: async (ctx, { conversationIds }) => {
		const now = Date.now();
		for (const conversationId of conversationIds) {
			for (const s of await pendingSessions(ctx, conversationId).take(10)) {
				await ctx.db.patch("sessions", s._id, { providerDeletedAt: now });
			}
			for (const c of await pendingConversations(ctx, conversationId).take(
				10
			)) {
				await ctx.db.patch("talk_conversations", c._id, {
					providerDeletedAt: now,
				});
			}
		}
		return null;
	},
	returns: v.null(),
});

export const listUnstamped = internalQuery({
	args: { now: v.number() },
	handler: async (ctx, { now }) => {
		const cutoff = now - SWEEP_AFTER_MS;
		const pending = await ctx.db
			.query("sessions")
			.withIndex("by_providerDeletedAt_and_elevenLabsConversationId", (q) =>
				q.eq("providerDeletedAt", undefined).gt("elevenLabsConversationId", "")
			)
			.take(SWEEP_BATCH);
		const conversations = await ctx.db
			.query("talk_conversations")
			.withIndex("by_providerDeletedAt_and_conversationId", (q) =>
				q.eq("providerDeletedAt", undefined).gt("conversationId", "")
			)
			.take(SWEEP_BATCH);
		return [
			...new Set([
				...pending.flatMap((s) =>
					s.createdAt < cutoff && s.elevenLabsConversationId !== undefined
						? [s.elevenLabsConversationId]
						: []
				),
				...conversations
					.filter((c) => c._creationTime < cutoff)
					.map((c) => c.conversationId),
			]),
		];
	},
	returns: v.array(v.string()),
});

export const sweep = internalAction({
	args: {},
	handler: async (ctx) => {
		const ids = await ctx.runQuery(internal.talk.provider.listUnstamped, {
			now: Date.now(),
		});
		const deleted: string[] = [];
		for (const id of ids) {
			if (await deleteConversation(id)) {
				deleted.push(id);
			}
		}
		if (deleted.length) {
			await ctx.runMutation(internal.talk.provider.markProviderDeleted, {
				conversationIds: deleted,
			});
		}
		return null;
	},
	returns: v.null(),
});

export const deleteConversations = internalAction({
	args: {
		attempt: v.optional(v.number()),
		conversationIds: v.array(v.string()),
	},
	handler: async (ctx, { conversationIds, attempt = 1 }) => {
		const failed: string[] = [];
		for (const id of conversationIds) {
			if (!(await deleteConversation(id))) {
				failed.push(id);
			}
		}
		if (failed.length && attempt < PURGE_DELETE_ATTEMPTS) {
			await ctx.scheduler.runAfter(
				2 ** attempt * 60_000,
				internal.talk.provider.deleteConversations,
				{
					attempt: attempt + 1,
					conversationIds: failed,
				}
			);
		} else if (failed.length) {
			console.error("[talk] provider delete gave up", failed);
		}
		return null;
	},
	returns: v.null(),
});
