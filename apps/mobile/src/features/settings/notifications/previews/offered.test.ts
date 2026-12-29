/** Who can choose what a notification shows of a message (#1324), and what the note says. */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({ chatV1: true, os: "ios" }));
vi.mock("react-native", () => ({
	Platform: {
		get OS() {
			return phone.os;
		},
	},
}));
vi.mock("@/lib/chat-v1", () => ({
	get CHAT_V1() {
		return phone.chatV1;
	},
}));

beforeEach(() => {
	vi.resetModules();
});
// The next file shares this worker's modules.
afterAll(() => {
	vi.resetModules();
});

describe.each([
	{ chatV1: true, offered: "name_and_message", os: "ios", says: "You choose" },
	{ chatV1: true, offered: null, os: "android", says: "Never what people" },
	{ chatV1: false, offered: null, os: "ios", says: "Never what was written" },
])("on $os, Chat v1: $chatV1", ({ chatV1, offered, os, says }) => {
	it("offers the choice only where a notification can show the message", async () => {
		Object.assign(phone, { chatV1, os });
		const { chatNote, chatPreviewsOf } = await import("../notifications-model");
		expect(chatPreviewsOf(undefined)).toBe(offered);
		expect(chatNote()).toContain(says);
	});
});
