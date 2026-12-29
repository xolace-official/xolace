/** Who can choose what a notification shows of a message (#1324, #1325), and what the note says. */
import { expect, it, vi } from "vitest";
import { chatNote, chatPreviewsOf } from "../notifications-model";

const phone = vi.hoisted(() => ({ chatV1: true }));
vi.mock("@/lib/chat-v1", () => ({
	get CHAT_V1() {
		return phone.chatV1;
	},
}));

it("offers the choice with Chat v1, on either phone, and promises nothing without it", () => {
	phone.chatV1 = true;
	expect(chatPreviewsOf(undefined)).toBe("name_and_message");
	expect(chatNote()).toContain("You choose");
	phone.chatV1 = false;
	expect(chatPreviewsOf(undefined)).toBeNull();
	expect(chatNote()).toContain("Never what was written");
});
