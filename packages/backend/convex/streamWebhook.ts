import { v } from "convex/values";
import { internal } from "./_generated/api";
import { httpAction, internalAction } from "./_generated/server";
import { shouldModerateChatMessage } from "./ai/chat/classify";
import { CRISIS_RESOURCES_KIND } from "./ai/chat/moderate";
import {
	listStreamEventHooks,
	type StreamEventHook,
	setStreamEventHooks,
	verifyStreamWebhookSignature,
} from "./integrations/stream";
import { streamGone } from "./lib/oldChat";

/**
 * Everything past verification returns 200, including every event we drop. A
 * non-2xx here is a retry from Stream's side and, after enough of them, a hook
 * Stream disables.
 */
export const streamEvents = httpAction(async (ctx, request) => {
	// Before the signature: its key may be gone too.
	if (streamGone()) {
		return new Response(null, { status: 200 });
	}
	// The raw bytes, not the parsed object: the HMAC is over the exact bytes
	// Stream signed, and re-serializing JSON does not reproduce them. Stream
	// gzips payloads above a size threshold (`enable_hook_payload_compression`)
	// and Convex hands the body over untouched. Sniffing the magic bytes rather
	// than `content-encoding` follows Stream's own reference handler.
	const body = new Uint8Array(await request.arrayBuffer());
	let rawBody: string;
	if (body[0] === 0x1f && body[1] === 0x8b) {
		try {
			rawBody = await ctx.runAction(internal.streamGunzip.gunzip, {
				body: body.buffer,
			});
		} catch {
			return new Response(null, { status: 200 });
		}
	} else {
		rawBody = new TextDecoder().decode(body);
	}
	const signed = await verifyStreamWebhookSignature(
		rawBody,
		request.headers.get("x-signature")
	);
	if (!signed) {
		return new Response("invalid signature", { status: 401 });
	}

	let event: {
		type?: unknown;
		channel_id?: unknown;
		user?: { id?: unknown };
		message?: { id?: unknown; text?: unknown; kind?: unknown };
	};
	try {
		event = JSON.parse(rawBody);
	} catch {
		return new Response(null, { status: 200 });
	}

	if (event.type !== "message.new") {
		return new Response(null, { status: 200 });
	}
	const senderId = event.user?.id;
	if (typeof event.channel_id !== "string" || typeof senderId !== "string") {
		return new Response(null, { status: 200 });
	}

	// Stream reuses this id across every retry of the same event.
	const webhookId = request.headers.get("x-webhook-id") ?? undefined;

	if (event.message?.kind === CRISIS_RESOURCES_KIND) {
		return new Response(null, { status: 200 });
	}

	const delivery = await ctx.runMutation(
		internal.xolacerChat.notifyNewMessage,
		{
			channelId: event.channel_id,
			senderId,
			text:
				typeof event.message?.text === "string"
					? event.message.text
					: undefined,
			webhookId,
		}
	);

	const { message } = event;
	if (
		delivery &&
		typeof message?.id === "string" &&
		typeof message.text === "string" &&
		shouldModerateChatMessage(message.text)
	) {
		await ctx.scheduler.runAfter(
			0,
			internal.ai.chat.moderate.moderateChatMessage,
			{
				...delivery,
				streamChannelId: event.channel_id,
				streamMessageId: message.id,
				text: message.text,
			}
		);
	}
	return new Response(null, { status: 200 });
});

const WEBHOOK_PATH = "/webhooks/stream";
const EVENT_TYPES = ["message.new"];

/**
 * Read-append-write, deliberately: Stream has no add-one endpoint, and a PATCH
 * deletes every hook missing from the array you submit.
 */
export const registerWebhook = internalAction({
	args: {},
	handler: async () => {
		const siteUrl = process.env.CONVEX_SITE_URL;
		if (!siteUrl) {
			throw new Error("CONVEX_SITE_URL is not set");
		}
		const url = `${siteUrl}${WEBHOOK_PATH}`;

		const existing = await listStreamEventHooks();
		const ours: StreamEventHook = {
			enabled: true,
			event_types: EVENT_TYPES,
			hook_type: "webhook",
			webhook_url: url,
		};

		const index = existing.findIndex((hook) => hook.webhook_url === url);
		const hooks =
			index === -1
				? [...existing, ours]
				: existing.map((hook, i) =>
						i === index ? { ...hook, ...ours } : hook
					);

		await setStreamEventHooks(hooks);
		return { hooks: hooks.length, url };
	},
	returns: v.object({ hooks: v.number(), url: v.string() }),
});
