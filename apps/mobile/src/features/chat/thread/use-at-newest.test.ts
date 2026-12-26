import type { LegendListRef } from "@legendapp/list/react-native";
import { expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { type MountedList, useNewestReached } from "./use-at-newest";

const listAt = (atEnd: boolean) =>
	({
		getState: () => ({
			isWithinMaintainScrollAtEndThreshold: atEnd,
			listen: () => () => undefined,
		}),
	}) as unknown as LegendListRef;

// The app's `onReached` is one function throughout, as React Compiler makes it. In the thread's
// own tests it is a new one each render, which would hide a listener left on the old list.
it("hears the list that takes another's place, with the same `onReached`", () => {
	const onReached = vi.fn();
	const hook = renderHook(
		(list: MountedList) => useNewestReached(list, true, onReached),
		listAt(false) as MountedList
	);
	hook.rerender(null);
	expect(onReached).not.toHaveBeenCalled();
	hook.rerender(listAt(true));
	expect(onReached).toHaveBeenCalledOnce();
});
