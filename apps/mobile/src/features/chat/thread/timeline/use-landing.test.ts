/** Which messages rise in at the end of the thread, through its hook. */
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import type { TimelineRow } from "./rows";
import { useLanding } from "./use-landing";

// The tests' renderer has no `useEffectEvent` yet: the same function, always the last one given.
vi.mock("react", async (load) => {
	const react = await load<typeof import("react")>();
	return {
		...react,
		useEffectEvent: (does: () => void) => {
			const last = react.useRef(does);
			last.current = does;
			return () => last.current();
		},
	};
});

const row = (place: number, mine = false): TimelineRow => ({
	big: false,
	canReply: true,
	first: true,
	id: `item-${place}`,
	kind: "message",
	last: true,
	mine,
	place,
	text: "Hi.",
	time: "9:41 PM",
});
const NEWEST = [row(30), row(31)];
const OLD = [row(8), row(9)];

const onMine = vi.fn();
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	vi.useRealTimers();
	onMine.mockReset();
});

function landing() {
	const hook = renderHook(
		({ away, rows }: { away: boolean; rows: TimelineRow[] }) => {
			const settled = useLanding(rows, away, onMine);
			return rows.flatMap((each) =>
				each.kind === "message" && each.place > settled ? [each.place] : []
			);
		},
		{ away: false, rows: NEWEST }
	);
	return (rows: TimelineRow[], away = false) => {
		hook.rerender({ away, rows });
		const rising = hook.result();
		act(() => vi.advanceTimersByTime(1000));
		return rising;
	};
}

it("lets one that arrives rise in, once", () => {
	const shows = landing();
	expect(shows([...NEWEST, row(32)])).toEqual([32]);
	expect(shows([...NEWEST, row(32)])).toEqual([]);
	expect(onMine).not.toHaveBeenCalled();
});

it("leaves the newest messages still when they come back to them from an old part", () => {
	const shows = landing();
	expect(shows(OLD, true)).toEqual([]);
	expect(shows(NEWEST)).toEqual([]);
});

it("lands the message that brought them back, and only that one", () => {
	const shows = landing();
	shows(OLD, true);
	expect(shows([...NEWEST, row(32, true)])).toEqual([32]);
	expect(onMine).toHaveBeenCalledOnce();
});
