import { useEffect, useRef } from "react";

/** A field's ref that also focuses it when `on` turns true later: `autoFocus` counts only as it mounts. */
export function useFocusWhen<T extends { focus: () => void }>(on: boolean) {
	const field = useRef<T>(null);
	const mountedOn = useRef(on);
	// biome-ignore lint/plugin/no-unreasoned-effect: moves the keyboard's focus once the caller knows nothing needs the room.
	useEffect(() => {
		if (on && !mountedOn.current) {
			field.current?.focus();
		}
	}, [on]);
	return field;
}
