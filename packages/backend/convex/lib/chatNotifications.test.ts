import { describe, expect, it } from "vitest";
import { must } from "../test/must.helpers";
import {
	chatNotificationContent,
	chatNotificationRoute,
	chatNotificationsAllowed,
	conversationIdFromChannelId,
	isChatNotificationType,
	MESSAGE_NOTIFICATION_WINDOW_MS,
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

	it("keeps Xolace as the title for an expiry and names nobody", () => {
		const content = chatNotificationContent("chat_expired");
		expect(content.title).toBe("Xolace");
		expect(chatNotificationContent("chat_expired", "River")).toEqual(content);
	});

	it("titles a message with the sender's name and says only that one arrived", () => {
		const content = chatNotificationContent("chat_message", "Camper 4F2A");
		expect(content.title).toBe("Camper 4F2A");
		expect(content.body).toBe("Sent you a message");
	});
});

describe("chatNotificationRoute", () => {
	const conversationId = "k17abc";
	const tappedAt = 1_754_600_000_000;

	it("routes a request to the chats list", () => {
		expect(
			chatNotificationRoute("chat_request", conversationId, tappedAt)
		).toEqual({
			params: { t: String(tappedAt), view: "chats" },
			pathname: "/connect",
		});
	});

	it("routes an accept into the conversation thread", () => {
		expect(
			chatNotificationRoute("chat_accepted", conversationId, tappedAt)
		).toEqual({
			params: { conversationId },
			pathname: "/chat/[conversationId]",
		});
	});

	it("routes a message into the conversation thread", () => {
		expect(
			chatNotificationRoute("chat_message", conversationId, tappedAt)
		).toEqual({
			params: { conversationId },
			pathname: "/chat/[conversationId]",
		});
	});

	it("routes a decline to the roster, not the dead conversation", () => {
		const route = chatNotificationRoute(
			"chat_declined",
			conversationId,
			tappedAt
		);
		expect(route).toEqual({
			params: { t: String(tappedAt), view: "xolacers" },
			pathname: "/connect",
		});
		expect(JSON.stringify(route)).not.toContain(conversationId);
	});

	it("routes an expiry to the roster, not the dead conversation", () => {
		const route = chatNotificationRoute(
			"chat_expired",
			conversationId,
			tappedAt
		);
		expect(route).toEqual({
			params: { t: String(tappedAt), view: "xolacers" },
			pathname: "/connect",
		});
		expect(JSON.stringify(route)).not.toContain(conversationId);
	});

	it("distinguishes a second tap from the first", () => {
		const first = chatNotificationRoute("chat_declined", conversationId, 1);
		const second = chatNotificationRoute("chat_declined", conversationId, 2);
		expect(first.params.t).not.toBe(second.params.t);
	});
});

describe("isChatNotificationType", () => {
	it("rejects nudge types and junk", () => {
		expect(isChatNotificationType("gentle_return")).toBe(false);
		expect(isChatNotificationType(undefined)).toBe(false);
	});
});

describe("chatNotificationsAllowed", () => {
	it("allows when the chat preference is absent", () => {
		expect(chatNotificationsAllowed({ enabled: true })).toBe(true);
	});

	it("allows when the chat preference is explicitly true", () => {
		expect(chatNotificationsAllowed({ chat: true, enabled: true })).toBe(true);
	});

	it("suppresses when the chat preference is explicitly false", () => {
		expect(chatNotificationsAllowed({ chat: false, enabled: true })).toBe(
			false
		);
	});

	it("suppresses when the master switch is off", () => {
		expect(chatNotificationsAllowed({ chat: true, enabled: false })).toBe(
			false
		);
	});

	it("suppresses when there is no preferences row", () => {
		expect(chatNotificationsAllowed(null)).toBe(false);
		expect(chatNotificationsAllowed(undefined)).toBe(false);
	});
});

describe("conversationIdFromChannelId", () => {
	it("drops anything that is not one of our channel ids", () => {
		expect(conversationIdFromChannelId("messaging:xolacer_k17abc")).toBeNull();
		expect(conversationIdFromChannelId("support_k17abc")).toBeNull();
		expect(conversationIdFromChannelId("xolacer_")).toBeNull();
		expect(conversationIdFromChannelId("")).toBeNull();
		expect(conversationIdFromChannelId(undefined)).toBeNull();
		expect(conversationIdFromChannelId(42)).toBeNull();
	});
});

describe("messageNotificationRecipient", () => {
	const conversation = {
		userProfileId: "seeker1",
		xolacerProfileId: "xolacer1",
	};

	it("notifies the xolacer when the seeker sent it", () => {
		expect(messageNotificationRecipient(conversation, "seeker1")).toBe(
			"xolacer1"
		);
	});

	it("notifies the seeker when the xolacer sent it", () => {
		expect(messageNotificationRecipient(conversation, "xolacer1")).toBe(
			"seeker1"
		);
	});

	it("drops a sender who is not on this row", () => {
		expect(messageNotificationRecipient(conversation, "stranger")).toBeNull();
		expect(messageNotificationRecipient(conversation, undefined)).toBeNull();
	});
});

describe("messageNotificationSuppressed", () => {
	const now = 1_754_600_000_000;

	it("notifies again once the window has passed", () => {
		expect(
			messageNotificationSuppressed(now - MESSAGE_NOTIFICATION_WINDOW_MS, now)
		).toBe(false);
	});
});

describe("messageNotifiedField", () => {
	const conversation = {
		userProfileId: "seeker1",
		xolacerProfileId: "xolacer1",
	};

	it("does not let a message silence the reply to it", () => {
		const now = 1_754_600_000_000;
		const row: {
			userProfileId: string;
			xolacerProfileId: string;
			lastNotifiedUserAt?: number;
			lastNotifiedXolacerAt?: number;
		} = { ...conversation };

		const toXolacer = must(
			messageNotificationRecipient(row, "seeker1"),
			"the xolacer recipient"
		);
		const xolacerField = messageNotifiedField(row, toXolacer);
		expect(messageNotificationSuppressed(row[xolacerField], now)).toBe(false);
		row[xolacerField] = now;

		const toSeeker = must(
			messageNotificationRecipient(row, "xolacer1"),
			"the seeker recipient"
		);
		const seekerField = messageNotifiedField(row, toSeeker);
		expect(seekerField).not.toBe(xolacerField);
		expect(messageNotificationSuppressed(row[seekerField], now + 45_000)).toBe(
			false
		);
	});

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
