import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { useEffect } from "react";

const TAG = "talk";

export function useKeepAwakeWhile(on: boolean) {
	// biome-ignore lint/plugin/no-unreasoned-effect: keeps the screen awake (expo-keep-awake) while on.
	useEffect(() => {
		if (!on) {
			return;
		}
		activateKeepAwakeAsync(TAG).catch(() => undefined);
		return () => {
			deactivateKeepAwake(TAG).catch(() => undefined);
		};
	}, [on]);
}
