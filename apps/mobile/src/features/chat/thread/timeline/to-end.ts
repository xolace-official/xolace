import type { LegendListRef } from "@legendapp/list/react-native";

/** The newest rows, drawn wherever they read: a screenful of short ones. */
export const READY_AT_END = { bottom: 16 };

/**
 * Down to the newest message. From more than a screen away it jumps: sliding there passes rows
 * that aren't drawn yet, which shows an empty chat on the way.
 */
export function toEnd(list: LegendListRef | null, reduced: boolean): void {
	if (!list) {
		return;
	}
	const { distanceFromEnd, scrollLength } = list.getState();
	list.scrollToEnd({
		animated: !reduced && distanceFromEnd <= scrollLength,
	});
}
