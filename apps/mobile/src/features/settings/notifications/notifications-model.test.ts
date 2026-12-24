import { chatNotificationsAllowed } from "@xolace/backend/convex/lib/chatNotifications";
import { describe, expect, it } from "vitest";
import {
	chatChoice,
	gentleChoice,
	gentleRemindersOn,
	type NotificationPrefs,
	nextNotificationPrefs,
} from "@/features/settings/notifications/notifications-model";

const prefs = (
	partial: Partial<NotificationPrefs> = {}
): NotificationPrefs => ({
	enabled: true,
	gentleReturn: true,
	milestone: true,
	patternNudge: true,
	...partial,
});

const allOff = prefs({
	enabled: false,
	gentleReturn: false,
	milestone: false,
	patternNudge: false,
});

describe("stored choice vs delivered state", () => {
	it("remembers an explicit mute through a master that is off", () => {
		expect(chatChoice(prefs({ chat: false, enabled: false }))).toBe(false);
	});
});

const enableChat = (p: NotificationPrefs) =>
	nextNotificationPrefs({ chat: true, gentle: gentleChoice(p) });

describe("toggling one family from a cold start", () => {
	it("does not switch on AI nudges when a fresh user turns on chat", () => {
		expect(gentleRemindersOn(enableChat(allOff))).toBe(false);
		expect(chatNotificationsAllowed(enableChat(allOff))).toBe(true);
	});
});
