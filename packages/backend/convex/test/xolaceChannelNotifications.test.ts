// @vitest-environment edge-runtime
/**
 * The Xolace-channel push fan-out (#378): same badge behavior as any other
 * chat push, titled "Xolace" since there is no counterpart, sent to every
 * member but the sender.
 */
import { describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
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

async function enableChatNotifications(
	user: Awaited<ReturnType<typeof asNewUser>>
) {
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
}

describe("xolaceChannelNotifications.sendXolaceChannelPush", () => {
	it("silent (inside the suppression window): badge only", async () => {
		sent.length = 0;
		unread.value = 6;
		const user = await asNewUser();
		await enableChatNotifications(user);
		await user.root.action(
			internal.xolaceChannelNotifications.sendXolaceChannelPush,
			{
				emotionalProfileId: user.profileId,
				silent: true,
			}
		);
		expect(sent).toHaveLength(1);
		expect(sent[0].notification).toMatchObject({ badge: 6 });
		expect(sent[0].notification.title).toBeUndefined();
	});
});
