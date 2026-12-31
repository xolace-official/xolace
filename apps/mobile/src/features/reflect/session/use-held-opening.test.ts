/**
 * A draft keeps the opening it was written under. Failure mode: "still do",
 * written under their own line, comes back under the default question, and the
 * mirror is told Xolace asked that.
 */
import { act } from "react";
import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";
import { renderHook } from "@/lib/test/mount-hook";
import type { Opening } from "../reflect-model";
import { useHeldOpening } from "./use-held-opening";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const who = vi.hoisted(() => ({ userId: "user_1" }));
const phone = vi.hoisted(() => ({
	listeners: new Set<(state: string) => void>(),
}));
vi.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: who.userId }) }));
vi.mock("@sentry/react-native", () => ({ captureException: vi.fn() }));
vi.mock("react-native", () => ({
	AppState: {
		addEventListener: (_: string, listener: (state: string) => void) => {
			phone.listeners.add(listener);
			return { remove: () => phone.listeners.delete(listener) };
		},
	},
	Platform: { OS: "ios" },
}));

const KEY = "xolace-reflect-draft";
const DEFAULT: Opening = {
	kind: "question",
	source: "default",
	text: "What's sitting with you?",
};
const LATE: Opening = { ...DEFAULT, source: "late", text: "Still up?" };
const LINE: Opening = {
	kind: "line",
	ref: "s1",
	source: "past_moment",
	text: "I miss my sister",
};
const PICKED: Opening = {
	kind: "question",
	ref: "e1",
	source: "monthly",
	text: "Who do you call?",
};

const props = (current: Opening, text: string, pickedAt?: number) => ({
	asked: current,
	current,
	draft: { picks: [] as string[], text },
	looking: true,
	nothingNew: false,
	part: "morning",
	pickedAt,
});
/** A line arriving over the question Reflect would ask without it. */
const over = (asked: Opening, text: string, pickedAt?: number) => ({
	...props(LINE, text, pickedAt),
	asked,
});
const mount = (first: ReturnType<typeof props>) =>
	renderHook(
		(p: ReturnType<typeof props>) =>
			useHeldOpening({ ...p, unsent: true }).opening,
		first
	);
/** Writes under `opening`, then leaves Reflect, which saves the draft. */
const leaveDraft = (opening: Opening, text = "still do") => {
	const hook = mount(props(opening, ""));
	hook.rerender(props(opening, text));
	hook.unmount();
};

beforeEach(async () => {
	vi.useFakeTimers({ now: 1_000_000 });
	who.userId = "user_1";
	await zustandJSONStorage.removeItem(KEY);
});
afterEach(() => {
	vi.useRealTimers();
});

const ASKED: Opening = {
	kind: "question",
	ref: "q1",
	source: "picked",
	text: "What is today asking of you?",
};
const NEXT: Opening = { ...ASKED, ref: "q2", text: "How is today going?" };

describe("the question while someone looks at it", () => {
	it("holds still when one arrives late, the hour turns, or theirs is marked shown", () => {
		const slow = mount(props(DEFAULT, ""));
		slow.rerender(props(ASKED, ""));
		expect(slow.result()).toEqual(DEFAULT);
		const hook = mount(props(ASKED, ""));
		hook.rerender(props(NEXT, ""));
		hook.rerender(props(LATE, ""));
		expect(hook.result()).toEqual(ASKED);
		hook.rerender(props(LATE, "a lot"));
		expect(hook.result()).toEqual(ASKED);
		hook.rerender(props(LATE, ""));
		expect(hook.result()).toEqual(ASKED);
	});

	it("gives way to a line they bring", () => {
		const hook = mount(props(ASKED, ""));
		hook.rerender(props(LINE, ""));
		expect(hook.result()).toEqual(LINE);
	});

	it("is a new one next time they look, and for another account", () => {
		const hook = mount(props(ASKED, ""));
		hook.rerender({ ...props(NEXT, ""), looking: false });
		hook.rerender(props(NEXT, ""));
		expect(hook.result()).toEqual(NEXT);
		who.userId = "user_2";
		hook.rerender(props(DEFAULT, ""));
		expect(hook.result()).toEqual(DEFAULT);
	});
});

describe("coming back to a question left open", () => {
	type Hook = ReturnType<typeof mount>;
	/** The app's state and the new part of the day reach the hook in one render. */
	const go = (
		hook: Hook,
		states: string[],
		next: Parameters<typeof mount>[0]
	) =>
		act(() => {
			for (const state of states) {
				for (const listener of phone.listeners) {
					listener(state);
				}
			}
			hook.rerender(next);
		});
	const AWAY = ["inactive", "background", "active"];
	const evening = (text = "") => ({ ...props(NEXT, text), part: "evening" });

	it("asks anew in another part of the day, and not before they left", () => {
		const hook = mount(props(ASKED, ""));
		hook.rerender(evening());
		expect(hook.result()).toEqual(ASKED);
		go(hook, AWAY, evening());
		expect(hook.result()).toEqual(NEXT);
		hook.rerender({ ...evening(), current: DEFAULT });
		expect(hook.result()).toEqual(NEXT);
	});

	it("holds still in the same part of the day, or for a glance at Control Center", () => {
		const hook = mount(props(ASKED, ""));
		go(hook, AWAY, props(NEXT, ""));
		expect(hook.result()).toEqual(ASKED);
		go(hook, ["inactive", "active"], evening());
		expect(hook.result()).toEqual(ASKED);
	});

	it("holds one they swapped to later in the day, for the rest of that part", () => {
		const hook = renderHook(
			(p: ReturnType<typeof props>) => useHeldOpening({ ...p, unsent: true }),
			props(DEFAULT, "")
		);
		hook.rerender(evening());
		act(() => hook.result().ask(ASKED));
		act(() => {
			for (const state of AWAY) {
				for (const listener of phone.listeners) {
					listener(state);
				}
			}
			hook.rerender(evening());
		});
		expect(hook.result().opening).toEqual(ASKED);
	});

	it("never changes once they have written or picked a word", () => {
		const hook = mount(props(ASKED, ""));
		hook.rerender(props(ASKED, "a lot"));
		go(hook, AWAY, evening("a lot"));
		expect(hook.result()).toEqual(ASKED);
		hook.rerender(evening());
		expect(hook.result()).toEqual(ASKED);
		const draft = { picks: ["hollow"], text: "" };
		const picked = mount({ ...props(ASKED, ""), draft });
		go(picked, AWAY, { ...evening(), draft });
		expect(picked.result()).toEqual(ASKED);
	});
});

describe("the opening a draft was written under", () => {
	it("comes back with the draft, and is what a send would carry", () => {
		leaveDraft(LINE);
		expect(mount(props(DEFAULT, "still do")).result()).toEqual(LINE);
	});

	it("outlasts the app dropping the line as Reflect closes", () => {
		const hook = mount(props(LINE, ""));
		hook.rerender(props(LINE, "still do"));
		hook.rerender(props(DEFAULT, "still do"));
		hook.unmount();
		expect(mount(props(DEFAULT, "still do")).result()).toEqual(LINE);
	});

	it("doesn't change under their words, by the hour or by a line that arrives", () => {
		const hook = mount(props(DEFAULT, "can't sleep"));
		hook.rerender(props(LATE, "can't sleep"));
		expect(hook.result()).toEqual(DEFAULT);
		hook.rerender(props(LINE, "can't sleep again"));
		expect(hook.result()).toEqual(DEFAULT);
	});

	it("gives way to a question picked since, not to one already waiting", () => {
		const hook = mount(props(LINE, "", 5));
		hook.rerender(props(LINE, "still do", 5));
		hook.unmount();
		const waiting = mount(props(PICKED, "still do", 5));
		expect(waiting.result()).toEqual(LINE);
		waiting.unmount();
		const picked = mount(props(PICKED, "still do", 6));
		expect(picked.result()).toEqual(PICKED);
		picked.unmount();
		expect(mount(props(DEFAULT, "still do")).result()).toEqual(PICKED);
	});

	it("takes a pick made before the clock was moved back", () => {
		leaveDraft(LINE);
		const later = Date.now() + 86_400_000;
		const hook = mount(props(PICKED, "still do", later));
		expect(hook.result()).toEqual(PICKED);
		hook.rerender(props(PICKED, "still do, yes", later));
		expect(hook.result()).toEqual(PICKED);
	});

	it("isn't replaced by a question they only read", () => {
		leaveDraft(LINE);
		expect(mount(props(PICKED, "still do")).result()).toEqual(LINE);
	});

	it("is never a line that arrives after the words", async () => {
		leaveDraft(DEFAULT, "long day");
		const picked = mount(over(PICKED, "long day", 7));
		expect(picked.result()).toEqual(PICKED);
		picked.unmount();
		await zustandJSONStorage.setItem(
			KEY,
			JSON.stringify({ savedAt: Date.now(), text: "old", userId: "user_1" })
		);
		expect(mount(over(DEFAULT, "old")).result()).toEqual(DEFAULT);
	});

	it("stays on screen when the words are cleared, whatever arrived over them", () => {
		leaveDraft(ASKED);
		const hook = mount(props(NEXT, "still do"));
		hook.rerender(props(NEXT, ""));
		expect(hook.result()).toEqual(ASKED);
		hook.rerender(props(NEXT, "something new"));
		expect(hook.result()).toEqual(ASKED);
		hook.rerender(over(NEXT, "something new"));
		hook.rerender(over(NEXT, ""));
		expect(hook.result()).toEqual(ASKED);
	});

	it("gives way, once the words are cleared, to a line brought after", () => {
		leaveDraft(ASKED);
		const hook = mount(props(NEXT, "still do"));
		hook.rerender(props(NEXT, ""));
		hook.rerender(over(NEXT, ""));
		expect(hook.result()).toEqual(LINE);
	});

	it("comes back with words they only picked", () => {
		const draft = { picks: ["hollow"], text: "" };
		const hook = mount(props(ASKED, ""));
		hook.rerender({ ...props(ASKED, ""), draft });
		hook.unmount();
		expect(mount({ ...props(NEXT, ""), draft }).result()).toEqual(ASKED);
	});

	it("loads a draft an older app saved, under what Reflect shows now", async () => {
		await zustandJSONStorage.setItem(
			KEY,
			JSON.stringify({ savedAt: Date.now(), text: "old", userId: "user_1" })
		);
		expect(mount(props(DEFAULT, "old")).result()).toEqual(DEFAULT);
	});

	it("never follows another account", () => {
		leaveDraft(LINE);
		who.userId = "user_2";
		const hook = mount(props(DEFAULT, "mine"));
		expect(hook.result()).toEqual(DEFAULT);
	});
});
