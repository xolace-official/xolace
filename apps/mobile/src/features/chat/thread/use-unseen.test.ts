/** The "N new messages" pill: what came while they were reading further up. */
import type { LegendListRef } from "@legendapp/list/react-native";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { useUnseen } from "./use-unseen";

/** A list that says whether it is at the end, as Legend List does. */
function listAt(atEnd: boolean) {
	const heard = new Set<(atEnd: boolean) => void>();
	const state = {
		isWithinMaintainScrollAtEndThreshold: atEnd,
		listen: (_: string, listener: (atEnd: boolean) => void) => {
			heard.add(listener);
			return () => heard.delete(listener);
		},
	};
	return {
		ref: { current: { getState: () => state } as unknown as LegendListRef },
		scrollTo: (end: boolean) =>
			act(() => {
				state.isWithinMaintainScrollAtEndThreshold = end;
				for (const listener of heard) {
					listener(end);
				}
			}),
	};
}

const open = (list: ReturnType<typeof listAt>) =>
	renderHook((arrived: number) => useUnseen(arrived, list.ref), 0 as number);

describe("messages that came while they were reading further up", () => {
	it("are counted until they are back at the end, then from none", () => {
		const list = listAt(false);
		const thread = open(list);
		thread.rerender(1);
		thread.rerender(3);
		expect(thread.result()).toBe(3);
		list.scrollTo(true);
		expect(thread.result()).toBe(0);
		list.scrollTo(false);
		expect(thread.result()).toBe(0);
		thread.rerender(4);
		expect(thread.result()).toBe(1);
	});

	it("aren't left counted when the end is reached just as one comes", () => {
		const list = listAt(false);
		const { getState } = list.ref.current;
		let asked = 0;
		// The end is reached after it was asked about, and before anything listens for it.
		list.ref.current.getState = () => {
			asked += 1;
			const state = getState();
			return asked === 1
				? state
				: { ...state, isWithinMaintainScrollAtEndThreshold: true };
		};
		const thread = open(list);
		thread.rerender(1);
		expect(thread.result()).toBe(0);
	});

	it("aren't counted at the end, where the list follows them", () => {
		const list = listAt(true);
		const thread = open(list);
		thread.rerender(2);
		list.scrollTo(false);
		expect(thread.result()).toBe(0);
	});
});
