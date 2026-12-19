import { useCallback, useEffect, useRef } from "react";

export function useTypingPause(onPause: () => void, delay = 8000) {
	const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	// biome-ignore lint/plugin/no-manual-memo: in the unmount cleanup effect's deps.
	const clearTimer = useCallback(() => {
		if (timerRef.current) {
			clearTimeout(timerRef.current);
			timerRef.current = null;
		}
	}, []);

	const resetTimer = () => {
		clearTimer();
		timerRef.current = setTimeout(onPause, delay);
	};

	// biome-ignore lint/plugin/no-unreasoned-effect: clears the typing-pause timer on unmount.
	useEffect(() => clearTimer, [clearTimer]);

	return { clearTimer, resetTimer };
}
