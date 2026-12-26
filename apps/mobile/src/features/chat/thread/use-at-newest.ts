import type { LegendListRef } from "@legendapp/list/react-native";
import { useEffect } from "react";

/** The timeline's list, or null while none is on screen. */
export type MountedList = LegendListRef | null;

/** As close to the end as the list needs to be to follow a new message by itself. */
const AT_END = "isWithinMaintainScrollAtEndThreshold";

/**
 * Whether they are at the newest message: the one test for the pill and for what is read. The
 * list knows the keyboard, the composer's height and a chat too short to scroll. Before it is
 * drawn they are, as a thread opens there.
 */
export const atNewest = (list: MountedList): boolean =>
	!list || list.getState()[AT_END];

/**
 * Calls `onReached` once they are at the newest message. Listens only while `waiting`, and again
 * to each list that takes another's place. With none on screen, nothing is reached.
 */
export function useNewestReached(
	list: MountedList,
	waiting: boolean,
	onReached: () => void
) {
	// biome-ignore lint/plugin/no-unreasoned-effect: listens to the native list for the end being reached.
	useEffect(() => {
		if (!(list && waiting)) {
			return;
		}
		const heard = (atEnd: boolean) => {
			if (atEnd) {
				onReached();
			}
		};
		// `listen` tells only of changes, and the end can be reached before it is listened for.
		heard(atNewest(list));
		return list.getState().listen(AT_END, heard);
	}, [list, onReached, waiting]);
}
