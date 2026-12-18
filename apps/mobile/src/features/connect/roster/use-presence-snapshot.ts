import { useIsFocused } from "expo-router/react-navigation";
import { useEffect, useEffectEvent, useState } from "react";
import { type DirectoryRow, presentIds, settleSnapshot } from "./roster-model";

export function usePresenceSnapshot(
	directory: readonly DirectoryRow[] | undefined
) {
	const [snapshot, setSnapshot] = useState<ReadonlySet<string> | null>(null);
	const settled = settleSnapshot(snapshot, directory);
	if (settled !== snapshot) {
		setSnapshot(settled);
	}

	const focused = useIsFocused();
	const retake = useEffectEvent(() => {
		if (directory) {
			setSnapshot(presentIds(directory));
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: retakes the presence snapshot each time the navigator focuses the screen.
	useEffect(() => {
		if (focused) {
			retake();
		}
	}, [focused]);

	return settled;
}
