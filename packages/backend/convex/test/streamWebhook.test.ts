// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { XOLACE_CHANNEL_ID } from "../lib/streamSetup";
import { scheduledCalls, seedConversation } from "./fixtures.helpers";
import { asNewUser } from "./harness.helpers";
import { aggregatesMock, noopJob } from "./mocks.helpers";
import { must } from "./must.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../chatNotifications", () => ({
	send: noopJob(),
	sendMessagePush: noopJob(),
}));
vi.mock("../xolaceChannelNotifications", () => ({
	broadcastXolaceChannelPush: noopJob(),
	sendXolaceChannelPush: noopJob(),
}));
vi.mock("../ai/chat/moderate", async (orig) => ({
	...(await orig<typeof import("../ai/chat/moderate")>()),
	moderateChatMessage: noopJob(),
}));

const SECRET = "test-stream-secret";

async function sign(body: string) {
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(SECRET),
		{ hash: "SHA-256", name: "HMAC" },
		false,
		["sign"]
	);
	const digest = await crypto.subtle.sign(
		"HMAC",
		key,
		new TextEncoder().encode(body)
	);
	return Array.from(new Uint8Array(digest))
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
	process.env.STREAM_API_KEY = "test-key";
	process.env.STREAM_API_SECRET = SECRET;
	process.env.XOLACER_CHAT_ENABLED = "true";
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

async function setup() {
	const user = await asNewUser();
	const conversationId = await seedConversation(user.root, user.profileId);
	await user.root.run(async (ctx) => {
		const prefs = must(
			await ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique(),
			"preferences"
		);
		await ctx.db.patch("preferences", prefs._id, {
			notifications: { ...prefs.notifications, enabled: true },
		});
	});
	const deliver = async (
		message: { id: string; text: string; kind?: string },
		webhookId = "wh_1"
	) => {
		const body = JSON.stringify({
			channel_id: `xolacer_${conversationId}`,
			message,
			type: "message.new",
			user: { id: user.profileId },
		});
		return user.root.fetch("/webhooks/stream", {
			body,
			headers: { "x-signature": await sign(body), "x-webhook-id": webhookId },
			method: "POST",
		});
	};
	return { conversationId, deliver, user };
}

describe("streamEvents", () => {
	it("a message schedules the push and then the moderation job with the message, not the payload", async () => {
		const { user, conversationId, deliver } = await setup();
		const response = await deliver({
			id: "msg_1",
			text: "i really can't do this anymore",
		});
		expect(response.status).toBe(200);

		const calls = await scheduledCalls(user.root);
		expect(calls.map((c) => c.name)).toEqual([
			"chatNotifications:sendMessagePush",
			"ai/chat/moderate:moderateChatMessage",
		]);
		expect(calls[1].args).toEqual({
			conversationId,
			senderRole: "user",
			streamChannelId: `xolacer_${conversationId}`,
			streamMessageId: "msg_1",
			text: "i really can't do this anymore",
		});
	});

	it("once chat has moved, pushes nothing and still counts it and checks it for a crisis", async () => {
		vi.stubEnv("CHAT_V1_LIVE", "true");
		const { user, conversationId, deliver } = await setup();
		const rowNow = () =>
			user.root.run((ctx) =>
				ctx.db.get("xolacer_conversations", conversationId)
			);
		await deliver({ id: "msg_1", text: "i really can't do this anymore" });
		expect((await scheduledCalls(user.root)).map((c) => c.name)).toEqual([
			"ai/chat/moderate:moderateChatMessage",
		]);
		const row = await rowNow();
		expect(row).toMatchObject({ lastMessageAt: Date.now(), messageCount: 1 });
		// So that the first message after the switch goes back off is pushed.
		expect(row).not.toHaveProperty("lastNotifiedUserAt");
		expect(row).not.toHaveProperty("lastNotifiedXolacerAt");

		vi.stubEnv("CHAT_V1_LIVE", "false");
		await deliver({ id: "msg_2", text: "i am still here" }, "wh_2");
		expect((await scheduledCalls(user.root)).map((c) => c.name)).toContain(
			"chatNotifications:sendMessagePush"
		);
	});

	it("once Stream is deleted, answers 200 and does nothing, signed or not", async () => {
		const { user, conversationId, deliver } = await setup();
		vi.stubEnv("STREAM_GONE", "true");
		vi.stubEnv("STREAM_API_KEY", undefined);
		vi.stubEnv("STREAM_API_SECRET", undefined);
		const { status } = await deliver({ id: "msg_1", text: "hello there" });
		expect(status).toBe(200);
		const unsigned = await user.root.fetch("/webhooks/stream", {
			body: "{}",
			method: "POST",
		});
		expect(unsigned.status).toBe(200);
		expect(await scheduledCalls(user.root)).toEqual([]);
		const row = await user.root.run((ctx) =>
			ctx.db.get("xolacer_conversations", conversationId)
		);
		expect(row?.messageCount).toBeUndefined();
	});

	it("a redelivered webhook id schedules no second moderation job", async () => {
		const { user, deliver } = await setup();
		await deliver(
			{ id: "msg_1", text: "i really can't do this anymore" },
			"wh_1"
		);
		await deliver(
			{ id: "msg_1", text: "i really can't do this anymore" },
			"wh_1"
		);
		const calls = await scheduledCalls(user.root);
		expect(
			calls.filter((c) => c.name.endsWith("moderateChatMessage"))
		).toHaveLength(1);
	});

	it("our own resources card is neither counted, pushed, nor moderated", async () => {
		const { user, conversationId, deliver } = await setup();
		await deliver({
			id: "sys_1",
			kind: "crisis_resources",
			text: "Support is available",
		});
		expect(await scheduledCalls(user.root)).toEqual([]);
		const row = await user.root.run((ctx) =>
			ctx.db.get("xolacer_conversations", conversationId)
		);
		expect(row?.messageCount ?? 0).toBe(0);
	});
});

describe("Xolace channel cache (#376)", () => {
	async function deliverXolace(
		user: Awaited<ReturnType<typeof asNewUser>>,
		message: { id: string; text: string },
		webhookId = "wh_xolace_1"
	) {
		const body = JSON.stringify({
			channel_id: XOLACE_CHANNEL_ID,
			message,
			type: "message.new",
			user: { id: user.profileId },
		});
		return user.root.fetch("/webhooks/stream", {
			body,
			headers: { "x-signature": await sign(body), "x-webhook-id": webhookId },
			method: "POST",
		});
	}

	it("a Xolace-channel message updates the cache and schedules the broadcast push (#378)", async () => {
		const user = await asNewUser();
		const before = Date.now();
		const response = await deliverXolace(user, {
			id: "msg_1",
			text: "New this week",
		});
		expect(response.status).toBe(200);

		const cache = must(
			await user.root.run((ctx) =>
				ctx.db.query("xolace_channel_cache").first()
			),
			"the channel cache"
		);
		expect(cache).toMatchObject({
			senderId: user.profileId,
			text: "New this week",
		});
		expect(cache.sentAt).toBeGreaterThanOrEqual(before);
		expect(cache.lastNotifiedAt).toBe(cache.sentAt);

		expect(await scheduledCalls(user.root)).toEqual([
			{
				args: { excludeProfileId: user.profileId, silent: false },
				name: "xolaceChannelNotifications:broadcastXolaceChannelPush",
			},
		]);
	});

	it("goes on once chat has moved, for builds still on Stream", async () => {
		vi.stubEnv("CHAT_V1_LIVE", "true");
		const user = await asNewUser();
		await deliverXolace(user, { id: "msg_1", text: "New this week" });
		expect((await scheduledCalls(user.root)).map((c) => c.name)).toEqual([
			"xolaceChannelNotifications:broadcastXolaceChannelPush",
		]);
	});

	it("a second Xolace-channel message inside the suppression window fans out silently", async () => {
		const user = await asNewUser();
		await deliverXolace(user, { id: "msg_1", text: "first" }, "wh_xolace_a");
		const firstCache = await user.root.run((ctx) =>
			ctx.db.query("xolace_channel_cache").first()
		);

		await deliverXolace(user, { id: "msg_2", text: "second" }, "wh_xolace_b");
		const secondCache = await user.root.run((ctx) =>
			ctx.db.query("xolace_channel_cache").first()
		);
		expect(secondCache?.text).toBe("second");
		expect(secondCache?.lastNotifiedAt).toBe(firstCache?.lastNotifiedAt);

		const calls = await scheduledCalls(user.root);
		expect(
			calls.filter(
				(c) =>
					c.name === "xolaceChannelNotifications:broadcastXolaceChannelPush"
			)
		).toEqual([
			{
				args: { excludeProfileId: user.profileId, silent: false },
				name: "xolaceChannelNotifications:broadcastXolaceChannelPush",
			},
			{
				args: { excludeProfileId: user.profileId, silent: true },
				name: "xolaceChannelNotifications:broadcastXolaceChannelPush",
			},
		]);
	});

	it("does not create or modify any xolacer_conversations row", async () => {
		const { user, conversationId, deliver } = await setup();
		await deliverXolace(user, { id: "msg_1", text: "New this week" });

		const conversations = await user.root.run((ctx) =>
			ctx.db.query("xolacer_conversations").collect()
		);
		expect(conversations).toHaveLength(1);
		expect(conversations[0]._id).toBe(conversationId);
		expect(conversations[0].messageCount ?? 0).toBe(0);

		await deliver({ id: "msg_2", text: "hey" });
		const row = await user.root.run((ctx) =>
			ctx.db.get("xolacer_conversations", conversationId)
		);
		expect(row?.messageCount).toBe(1);
	});

	it("the x-webhook-id dedupe guard prevents a replayed Xolace event from overwriting the cache", async () => {
		const user = await asNewUser();
		await deliverXolace(user, { id: "msg_1", text: "first" }, "wh_xolace_1");
		await deliverXolace(user, { id: "msg_1", text: "first" }, "wh_xolace_1");

		const rows = await user.root.run((ctx) =>
			ctx.db.query("xolace_channel_cache").collect()
		);
		expect(rows).toHaveLength(1);

		await deliverXolace(user, { id: "msg_2", text: "second" }, "wh_xolace_2");
		const cache = await user.root.run((ctx) =>
			ctx.db.query("xolace_channel_cache").first()
		);
		expect(cache?.text).toBe("second");
	});
});
