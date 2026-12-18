import { useIsFocused } from "expo-router/react-navigation";
import { useState } from "react";
import { type DirectoryRow, presentIds, settleSnapshot } from "./roster-model";

export function usePresenceSnapshot(
	directory: readonly DirectoryRow[] | undefined
) {
	const [snapshot, setSnapshot] = useState<ReadonlySet<string> | null>(null);
	const settled = settleSnapshot(snapshot, directory);
	if (settled !== snapshot) {
		setSnapshot(settled);
	}

	// Coming back to the screen retakes it, in the same render as the focus (the first
	// load is the settle above).
	const focused = useIsFocused();
	const [seenFocused, setSeenFocused] = useState(focused);
	if (focused !== seenFocused) {
		setSeenFocused(focused);
		if (focused && directory) {
			setSnapshot(presentIds(directory));
		}
	}

	return settled;
}
