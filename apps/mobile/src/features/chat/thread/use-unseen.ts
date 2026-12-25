import type { LegendListRef } from "@legendapp/list/react-native";
import { type RefObject, useEffect, useRef, useState } from "react";

/** As close to the end as the list needs to be to follow a new message by itself. */
const AT_END = "isWithinMaintainScrollAtEndThreshold";

/**
 * How many of theirs came while you were reading further up: none once you are back at the end.
 * It asks the list as one comes, and listens only while some are unseen, so the keyboard, which
 * moves the end too, re-renders nothing. `arrived` is how many have come since it opened.
 */
export function useUnseen(
	arrived: number,
	list: RefObject<LegendListRef | null>
): number {
	const [unseen, setUnseen] = useState(0);
	const counted = useRef(arrived);
	// biome-ignore lint/plugin/no-unreasoned-effect: asks the native list where it is as a message comes.
	useEffect(() => {
		const came = arrived - counted.current;
		counted.current = arrived;
		if (came > 0 && !list.current?.getState()[AT_END]) {
			setUnseen((before) => before + came);
		}
	}, [arrived, list]);
	const waiting = unseen > 0;
	// biome-ignore lint/plugin/no-unreasoned-effect: listens to the native list for the end being reached.
	useEffect(() => {
		if (!waiting) {
			return;
		}
		const heard = (atEnd: boolean) => {
			if (atEnd) {
				setUnseen(0);
			}
		};
		// `listen` tells only of changes, and the end can be reached before it is listened for.
		const state = list.current?.getState();
		heard(state?.[AT_END] ?? false);
		return state?.listen(AT_END, heard);
	}, [list, waiting]);
	return unseen;
}
