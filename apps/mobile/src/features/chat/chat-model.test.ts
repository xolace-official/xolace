import { describe, expect, it } from "vitest";
import { chatListState, threadState } from "./chat-model";
import { ACCEPTED, INBOX, MESSAGES, THREAD } from "./dev/fixtures";

const LIVE = { live: true };

describe("while Chat v1 isn't live", () => {
	it("holds, whatever else has arrived", () => {
		const off = { live: false };
		expect(chatListState(off, undefined).phase).toBe("holding");
		expect(chatListState(off, INBOX).phase).toBe("holding");
		expect(threadState(off, THREAD, MESSAGES).phase).toBe("holding");
	});
});

describe("the list", () => {
	it("previews who said the last thing, or what happened", () => {
		const [theirs, ...others] = INBOX;
		const mine = MESSAGES.find((item) => item.mine);
		const state = chatListState(LIVE, [
			{ ...theirs, lastItem: ACCEPTED },
			{ ...theirs, lastItem: mine ?? null },
			...others,
		]);
		expect(state).toMatchObject({
			phase: "ready",
			rows: [
				{ name: "River", preview: "River accepted the request" },
				{ name: "River", preview: "You: Hi River, is now okay?" },
			],
		});
	});
});

describe("the thread", () => {
	it("tells a conversation that isn't theirs from one still loading", () => {
		expect(threadState(LIVE, undefined, undefined).phase).toBe("loading");
		expect(threadState(LIVE, null, undefined).phase).toBe("gone");
	});

	it("shows an item this build doesn't know as its fallback text", () => {
		const later = {
			...ACCEPTED,
			event: { kind: "rested" as const },
			fallbackText: "This chat is resting",
		};
		expect(threadState(LIVE, THREAD, [later])).toMatchObject({
			rows: [{ kind: "note", text: "This chat is resting" }],
		});
	});
});
