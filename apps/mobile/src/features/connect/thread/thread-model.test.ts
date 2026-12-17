import { describe, expect, it } from "vitest";
import {
	CLOSED,
	DECLINED,
	INCOMING,
	OPEN,
	REQUESTED,
	RESTING,
} from "./dev/thread-fixtures";
import {
	resourceRow,
	statusBar,
	threadBody,
	threadState,
} from "./thread-model";

const MENTIONS_BLOCK = /block/i;

describe("threadBody", () => {
	it("waits on Stream only where a channel exists", () => {
		expect(threadBody(REQUESTED, "connecting").kind).toBe("no-channel");
		expect(threadBody(DECLINED, "ready")).toEqual({
			kind: "no-channel",
			note: "Nothing was said here.",
		});
		expect(threadBody(OPEN, "connecting").kind).toBe("connecting");
		expect(threadBody(OPEN, "unavailable").kind).toBe("unavailable");
		expect(threadBody(OPEN, "ready").kind).toBe("messages");
	});
});

describe("statusBar", () => {
	it("leaves an open thread to the composer", () => {
		expect(statusBar(OPEN).kind).toBe("composer");
	});

	it("says the same thing for every close, and never names a block", () => {
		const bar = statusBar(CLOSED);
		expect(bar).toMatchObject({
			findAnother: true,
			kind: "closed",
		});
		expect(
			bar.kind === "closed" && bar.copy.map((r) => r.text).join("")
		).not.toMatch(MENTIONS_BLOCK);
		expect(statusBar(DECLINED).kind === "closed").toBe(true);
	});

	it("holds the bar for a seeded rest until the real row lands", () => {
		expect(statusBar({ ...RESTING, seeded: true }).kind).toBe("holding");
		expect(statusBar({ ...INCOMING, seeded: true }).kind).toBe("accept");
	});

	it("never offers a Xolacer someone else on a close", () => {
		expect(statusBar({ ...CLOSED, role: "xolacer" })).toMatchObject({
			findAnother: false,
			rate: null,
		});
	});
});

describe("resourceRow", () => {
	it("calls a phone line and opens nothing for a text one", () => {
		const call = resourceRow({ label: "988", type: "phone", value: "988" });
		expect(call).toMatchObject({ action: "Call", phone: true, url: "tel:988" });
		expect(
			resourceRow({ label: "Text HOME", type: "text", value: "to 741741" })
		).toMatchObject({ action: null, url: null });
	});
});

describe("threadState", () => {
	const base = {
		answering: false,
		blocking: { open: false, pending: false },
		channel: null,
		stream: "ready" as const,
	};

	it("loads, then says the thread is gone", () => {
		expect(threadState({ ...base, conversation: undefined })).toEqual({
			phase: "loading",
		});
		expect(threadState({ ...base, conversation: null })).toEqual({
			phase: "gone",
		});
	});

	it("says messages stay when blocking a thread that has a channel", () => {
		const s = threadState({
			...base,
			blocking: { open: true, pending: false },
			conversation: OPEN,
		});
		expect(s.phase === "ready" && s.blocking).toEqual({
			history: true,
			open: true,
			pending: false,
		});
	});

	it("has no history to keep before a request is accepted", () => {
		const s = threadState({ ...base, conversation: REQUESTED });
		expect(s.phase === "ready" && s.blocking.history).toBe(false);
		expect(s.phase === "ready" && s.body.kind).toBe("no-channel");
	});
});
