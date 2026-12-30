import { afterAll, beforeEach, expect, it, vi } from "vitest";

const setOpenChat = vi.fn();
beforeEach(() => {
	vi.resetModules();
	vi.doMock("@/modules/chat-push", () => ({ setOpenChat }));
});
afterAll(() => {
	vi.doUnmock("@/modules/chat-push");
	vi.resetModules();
});

// Android's push code runs beside the app, and shows nothing over the chat it was told of (#1325).
it("tells the phone which chat is open, and that none is once it closes", async () => {
	const {
		clearActiveNotificationConversation,
		setActiveNotificationConversation,
	} = await import("./notification-suppression");
	setActiveNotificationConversation("river");
	expect(setOpenChat).toHaveBeenLastCalledWith("river");
	// The one before closes after the next has opened.
	setActiveNotificationConversation("ash");
	clearActiveNotificationConversation("river");
	expect(setOpenChat).toHaveBeenLastCalledWith("ash");
	clearActiveNotificationConversation("ash");
	expect(setOpenChat).toHaveBeenLastCalledWith(null);
});
