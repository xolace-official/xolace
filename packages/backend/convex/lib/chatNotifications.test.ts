import { describe, expect, it } from "vitest";
import {
	chatNotificationContent,
	chatNotificationsAllowed,
	messageNotificationRecipient,
	messageNotificationSuppressed,
	messageNotifiedField,
} from "./chatNotifications";

describe("chatNotificationContent", () => {
	it("puts the counterpart's pseudonym in the title, not the body", () => {
		const content = chatNotificationContent("chat_request", "Camper 4F2A");
		expect(content.title).toBe("Camper 4F2A");
		expect(content.body).not.toContain("Camper 4F2A");
	});

	it("keeps Xolace as the title for a decline and names nobody", () => {
		const content = chatNotificationContent("chat_declined");
		expect(content.title).toBe("Xolace");
		expect(chatNotificationContent("chat_declined", "Camper 4F2A")).toEqual(
			content
		);
	});
});

describe("chatNotificationsAllowed", () => {
	it("suppresses when the master switch is off", () => {
		expect(chatNotificationsAllowed({ chat: true, enabled: false })).toBe(
			false
		);
	});
});

describe("messageNotificationRecipient", () => {
	const conversation = {
		userProfileId: "seeker1",
		xolacerProfileId: "xolacer1",
	};

	it("drops a sender who is not on this row", () => {
		expect(messageNotificationRecipient(conversation, "stranger")).toBeNull();
		expect(messageNotificationRecipient(conversation, undefined)).toBeNull();
	});
});

describe("messageNotifiedField", () => {
	const conversation = {
		userProfileId: "seeker1",
		xolacerProfileId: "xolacer1",
	};

	it("still suppresses a burst from the same sender", () => {
		const now = 1_754_600_000_000;
		const row: {
			userProfileId: string;
			xolacerProfileId: string;
			lastNotifiedUserAt?: number;
			lastNotifiedXolacerAt?: number;
		} = { ...conversation, lastNotifiedXolacerAt: now };
		const field = messageNotifiedField(row, "xolacer1");
		expect(messageNotificationSuppressed(row[field], now + 30_000)).toBe(true);
	});
});
