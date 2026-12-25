/** Who is typing, on this phone's own timer: the server never says when it stops. */
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";

const server = vi.hoisted(() => ({ answers: {} as Record<string, unknown> }));
vi.mock("convex/react", () => ({ useQueries: () => server.answers }));

let useTyping: typeof import("./use-typing").useTyping;
const CHATS = ["river", "wren"];
const open = () => renderHook(useTyping, CHATS);
type Opened = ReturnType<typeof open>;

/** The server's answers from now on, keyed by chat. */
const says = (chats: Opened, answers: Record<string, unknown>) => {
	server.answers = answers;
	chats.rerender(CHATS);
};
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const typing = (chats: Opened) => [...chats.result()];

beforeEach(async () => {
	vi.resetModules();
	vi.useFakeTimers();
	server.answers = {};
	({ useTyping } = await import("./use-typing"));
	return () => vi.useRealTimers();
});

describe("typing", () => {
	it.each([
		["right", 0],
		["an hour fast", 3_600_000],
		["an hour slow", -3_600_000],
	])("ends when its time is up, on a phone whose clock is %s", (_, off) => {
		const until = Date.now() - off + 5000;
		const chats = open();
		says(chats, { river: { leftMs: 5000, until } });
		expect(typing(chats)).toEqual(["river"]);
		pass(4999);
		expect(typing(chats)).toEqual(["river"]);
		pass(1);
		expect(typing(chats)).toEqual([]);
	});

	it("goes on while they do, and each chat ends on its own", () => {
		const chats = open();
		says(chats, { river: { leftMs: 5000, until: 5 } });
		pass(3000);
		says(chats, {
			river: { leftMs: 5000, until: 8 },
			wren: { leftMs: 1000, until: 4 },
		});
		expect(typing(chats)).toEqual(["river", "wren"]);
		pass(1000);
		expect(typing(chats)).toEqual(["river"]);
		pass(4000);
		expect(typing(chats)).toEqual([]);
	});

	it("ends at once when the server says so, as when their message comes", () => {
		const chats = open();
		says(chats, { river: { leftMs: 5000, until: 5 } });
		says(chats, { river: null });
		expect(typing(chats)).toEqual([]);
	});

	it("doesn't start again on a screen opened later, which gets the same old answer", () => {
		const list = open();
		says(list, { river: { leftMs: 5000, until: 5 } });
		pass(60_000);
		expect(typing(open())).toEqual([]);
	});

	it("isn't shown when the server refuses, as at sign-out", () => {
		const chats = open();
		says(chats, { river: new Error("Not signed in"), wren: undefined });
		expect(typing(chats)).toEqual([]);
	});
});
