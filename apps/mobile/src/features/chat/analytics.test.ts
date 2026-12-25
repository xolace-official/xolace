import { describe, expect, it, vi } from "vitest";
import { trackChat } from "./analytics";

describe("chat events (#1297)", () => {
	it("drops a key the event doesn't list, and a value that isn't one of its own", () => {
		const capture = vi.fn();
		const sneaked = {
			kind: "xolacer_chat",
			queued_offline: false,
			text: "I can't sleep",
		} as const;
		trackChat({ capture }, "chat_message_sent", sneaked);
		trackChat({ capture }, "chat_message_not_sent", {
			reason: "I can't sleep" as "other",
		});
		expect(capture.mock.calls).toEqual([
			["chat_message_sent", { kind: "xolacer_chat", queued_offline: false }],
			["chat_message_not_sent", {}],
		]);
	});

	it("never fails the send when the capture does", () => {
		const logged = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		const capture = () => {
			throw new Error("PostHog is down");
		};
		expect(() =>
			trackChat({ capture }, "chat_message_not_sent", { reason: "ended" })
		).not.toThrow();
		logged.mockRestore();
	});
});
