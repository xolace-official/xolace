import { describe, expect, it } from "vitest";
import {
	clearActiveNotificationConversation,
	conversationNotificationIds,
	setActiveNotificationConversation,
	suppressedInForeground,
} from "@/lib/notification-suppression";

describe("suppressedInForeground", () => {
	it("suppresses a conversation notification for the active thread", () => {
		setActiveNotificationConversation("c1");
		expect(
			suppressedInForeground({ conversationId: "c1", type: "chat_request" })
		).toBe(true);

		clearActiveNotificationConversation("c1");
	});

	it("does not let a stale screen clear a newer active thread", () => {
		setActiveNotificationConversation("c2");
		clearActiveNotificationConversation("c1");
		expect(
			suppressedInForeground({ conversationId: "c2", type: "chat_message" })
		).toBe(true);
		clearActiveNotificationConversation("c2");
	});

	it("leaves AI nudges alone", () => {
		expect(suppressedInForeground({ type: "gentle_return" })).toBe(false);
		expect(suppressedInForeground({ type: "pattern_nudge" })).toBe(false);
		expect(suppressedInForeground({ type: "milestone" })).toBe(false);
		expect(suppressedInForeground({ screen: "quotes" })).toBe(false);
	});

	it("suppresses a kit timer's end: its screen says it (#1235)", () => {
		expect(suppressedInForeground({ type: "kit_timer" })).toBe(true);
	});

	it("always suppresses a piece's push: the app shows its own banner (#1005)", () => {
		expect(suppressedInForeground({ pieceId: "p1", type: "piece_ready" })).toBe(
			true
		);
		expect(
			suppressedInForeground({ pieceId: "p1", type: "piece_failed" })
		).toBe(true);
	});
});

const presented = (identifier: string, data?: Record<string, unknown>) => ({
	request: { content: { data }, identifier },
});

describe("conversationNotificationIds", () => {
	it("picks only the ones for this conversation", () => {
		const ids = conversationNotificationIds(
			[
				presented("a", { conversationId: "c1", type: "chat_message" }),
				presented("b", { conversationId: "c2", type: "chat_message" }),
				presented("c", { conversationId: "c1", type: "chat_accepted" }),
			],
			"c1"
		);
		expect(ids).toEqual(["a", "c"]);
	});
});
