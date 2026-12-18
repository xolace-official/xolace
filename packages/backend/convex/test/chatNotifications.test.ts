// @vitest-environment edge-runtime
/**
 * The icon badge rides on the chat push (#343): `send` forwards whatever
 * `badge` the message path fetched from Stream, and the lifecycle types —
 * which never have one — leave the icon alone.
 */
import { describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import { seedConversation } from "./fixtures.helpers";
import { asNewUser } from "./harness.helpers";
import { aggregatesMock } from "./mocks.helpers";
import { must } from "./must.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());

const unread = vi.hoisted(() => ({ value: 0 as number | Error }));
vi.mock("../integrations/stream", async (orig) => ({
	...(await orig<typeof import("../integrations/stream")>()),
	getStreamUnreadCount: () => {
		if (unread.value instanceof Error) {
			return Promise.reject(unread.value);
		}
		return Promise.resolve(unread.value);
	},
}));

interface Sent {
	notification: { badge?: number; title?: string; body?: string };
}
const sent = vi.hoisted(() => [] as Sent[]);
vi.mock("../lib/pushNotifications", () => ({
	sendPushToProfile: (_ctx: unknown, args: Sent) => {
		sent.push(args);
		return Promise.resolve();
	},
}));

async function recipient() {
	const user = await asNewUser();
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
	const conversationId = await seedConversation(user.root, user.profileId);
	return { conversationId, user };
}

describe("chatNotifications.sendMessagePush", () => {
	it("Stream down: the push still goes, without a badge", async () => {
		sent.length = 0;
		unread.value = new Error("stream 503");
		const { user, conversationId } = await recipient();
		await user.root.action(internal.chatNotifications.sendMessagePush, {
			conversationId,
			counterpartName: "Camper",
			emotionalProfileId: user.profileId,
		});
		expect(sent).toHaveLength(1);
		expect(sent[0].notification.badge).toBeUndefined();
	});

	it("silent (inside the suppression window): badge only, nothing to display", async () => {
		sent.length = 0;
		unread.value = 2;
		const { user, conversationId } = await recipient();
		await user.root.action(internal.chatNotifications.sendMessagePush, {
			conversationId,
			counterpartName: "",
			emotionalProfileId: user.profileId,
			silent: true,
		});
		expect(sent).toHaveLength(1);
		expect(sent[0].notification).toMatchObject({ badge: 2 });
		expect(sent[0].notification.title).toBeUndefined();
		expect(sent[0].notification.body).toBeUndefined();
	});

	it("silent with Stream down sends nothing at all", async () => {
		sent.length = 0;
		unread.value = new Error("stream 503");
		const { user, conversationId } = await recipient();
		await user.root.action(internal.chatNotifications.sendMessagePush, {
			conversationId,
			counterpartName: "",
			emotionalProfileId: user.profileId,
			silent: true,
		});
		expect(sent).toHaveLength(0);
	});
});
