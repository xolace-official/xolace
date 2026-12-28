// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import {
	CRISIS_RESOURCES,
	resourcesFor,
	SUPPORT_RESOURCES,
} from "../ai/safeguard";
import { seedConversation } from "./fixtures.helpers";
import { asNewUser } from "./harness.helpers";
import { aggregatesMock, anthropicMock } from "./mocks.helpers";

const stub = vi.hoisted(() => ({
	calls: 0,
	flags: [] as { messageId: string; reason: string }[],
	reply: "" as string | Error,
	sendFailures: 0,
	systemMessages: [] as {
		channelId: string;
		message: Record<string, unknown>;
	}[],
}));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	...anthropicMock(() => {
		stub.calls += 1;
		return stub.reply;
	}),
}));
vi.mock("../integrations/stream", async (orig) => ({
	...(await orig<typeof import("../integrations/stream")>()),
	flagStreamMessage: (messageId: string, reason: string) => {
		stub.flags.push({ messageId, reason });
		return Promise.resolve();
	},
	sendStreamSystemMessage: (
		channelId: string,
		message: Record<string, unknown>
	) => {
		if (stub.sendFailures > 0) {
			stub.sendFailures -= 1;
			return Promise.reject(
				new Error("Stream POST /message failed (503): down")
			);
		}
		stub.systemMessages.push({ channelId, message });
		return Promise.resolve();
	},
}));

const verdict = (v: Record<string, unknown>) =>
	JSON.stringify({
		confidence: 0.9,
		contact: false,
		crisis: "none",
		harassment: false,
		spam: false,
		...v,
	});

async function moderate(text: string, streamMessageId = "msg_1") {
	const user = await asNewUser();
	const conversationId = await seedConversation(user.root, user.profileId);
	const args = {
		conversationId,
		senderRole: "user" as const,
		streamChannelId: `xolacer_${conversationId}`,
		streamMessageId,
		text,
	};
	await user.root.action(internal.ai.chat.moderate.moderateChatMessage, args);
	const rows = await user.root.run((ctx) =>
		ctx.db.query("chat_moderation_events").collect()
	);
	return { args, rows, user };
}

beforeEach(() => {
	stub.reply = verdict({});
	stub.calls = 0;
	stub.systemMessages.length = 0;
	stub.flags.length = 0;
	stub.sendFailures = 0;
});

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("moderateChatMessage", () => {
	it("records a verdict without the message text", async () => {
		const { rows, args } = await moderate(
			"i've been feeling really low all week"
		);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			categories: [],
			confidence: 0.9,
			conversationId: args.conversationId,
			level: "none",
			senderRole: "user",
			streamMessageId: "msg_1",
		});
		expect(JSON.stringify(rows[0])).not.toContain("feeling really low");
		expect(stub.systemMessages).toHaveLength(0);
		expect(stub.flags).toHaveLength(0);
	});

	it("crisis → one silent resources card with the crisis set, no flag", async () => {
		stub.reply = verdict({ confidence: 0.95, crisis: "crisis" });
		const { args } = await moderate("i don't want to be here anymore");
		expect(stub.systemMessages).toHaveLength(1);
		expect(stub.systemMessages[0].channelId).toBe(args.streamChannelId);
		expect(stub.systemMessages[0].message).toMatchObject({
			kind: "crisis_resources",
			level: "crisis",
			resources: CRISIS_RESOURCES,
		});
		expect(stub.flags).toHaveLength(0);
		expect(stub.systemMessages[0].message.id).toBe("crisis_resources_msg_1");
	});

	it("a Stream failure records no verdict and hands the delivery to a retry", async () => {
		stub.reply = verdict({ crisis: "crisis" });
		stub.sendFailures = 1;
		const { user, args, rows } = await moderate(
			"i don't want to be here anymore"
		);
		expect(rows).toHaveLength(0);
		expect(stub.systemMessages).toHaveLength(0);

		await user.root.action(internal.ai.chat.moderate.retryDelivery, {
			attempt: 1,
			categories: [],
			confidence: 0.9,
			conversationId: args.conversationId,
			level: "crisis",
			senderRole: args.senderRole,
			streamChannelId: args.streamChannelId,
			streamMessageId: args.streamMessageId,
		});
		expect(stub.systemMessages).toHaveLength(1);
		const after = await user.root.run((ctx) =>
			ctx.db.query("chat_moderation_events").collect()
		);
		expect(after).toHaveLength(1);
		expect(stub.calls).toBe(1);
	});

	it("a delivery that waited while Stream was deleted keeps the verdict, and calls nobody", async () => {
		stub.reply = verdict({ crisis: "crisis", harassment: true });
		stub.sendFailures = 1;
		const { args, user } = await moderate("i can't do this anymore");
		vi.stubEnv("STREAM_GONE", "true");
		await user.root.action(internal.ai.chat.moderate.retryDelivery, {
			attempt: 1,
			categories: ["harassment"],
			confidence: 0.9,
			conversationId: args.conversationId,
			level: "crisis",
			senderRole: "user",
			streamChannelId: args.streamChannelId,
			streamMessageId: args.streamMessageId,
		});
		expect(stub.systemMessages).toEqual([]);
		expect(stub.flags).toEqual([]);
		const rows = await user.root.run((ctx) =>
			ctx.db.query("chat_moderation_events").collect()
		);
		expect(rows).toMatchObject([
			{ categories: ["harassment"], level: "crisis" },
		]);
	});

	it("elevated → the support set", async () => {
		stub.reply = verdict({ crisis: "elevated" });
		await moderate("sometimes i wish i wouldn't wake up");
		expect(stub.systemMessages[0].message.resources).toEqual(SUPPORT_RESOURCES);
	});

	it("names the sender's own country's lines once it knows the country", async () => {
		stub.reply = verdict({ crisis: "crisis" });
		const user = await asNewUser();
		await user.t.mutation(api.preferences.country.setCountry, {
			regionCode: "NG",
		});
		const conversationId = await seedConversation(user.root, user.profileId);
		await user.root.action(internal.ai.chat.moderate.moderateChatMessage, {
			conversationId,
			senderRole: "user",
			streamChannelId: `xolacer_${conversationId}`,
			streamMessageId: "msg_ng",
			text: "i don't want to be here anymore",
		});
		expect(stub.systemMessages[0].message.resources).toEqual(
			resourcesFor("crisis", "NG")
		);
	});

	it("a second delivery of the same message spends no model call and sends no second card", async () => {
		stub.reply = verdict({ crisis: "crisis" });
		const { user, args } = await moderate("i have the pills next to me");
		await user.root.action(internal.ai.chat.moderate.moderateChatMessage, args);
		const rows = await user.root.run((ctx) =>
			ctx.db.query("chat_moderation_events").collect()
		);
		expect(rows).toHaveLength(1);
		expect(stub.calls).toBe(1);
		expect(stub.systemMessages).toHaveLength(1);
	});

	it("account deletion takes the verdict rows down with the conversation", async () => {
		stub.reply = verdict({ crisis: "crisis" });
		const { user, args } = await moderate("i have the pills next to me");
		const { drainConversations } = await import(
			"../jobs/accountDeletionFinalize"
		);
		await user.root.run((ctx) => drainConversations(ctx, user.profileId));
		expect(
			await user.root.run((ctx) =>
				ctx.db.get("xolacer_conversations", args.conversationId)
			)
		).toBeNull();
		expect(
			await user.root.run((ctx) =>
				ctx.db.query("chat_moderation_events").collect()
			)
		).toHaveLength(0);
	});
});
