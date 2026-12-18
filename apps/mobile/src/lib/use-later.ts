import { useEffect, useRef } from "react";

export function useLater() {
	const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
	// biome-ignore lint/plugin/no-unreasoned-effect: clears the pending timers on unmount.
	useEffect(() => {
		const pending = timers.current;
		return () => {
			for (const id of pending) {
				clearTimeout(id);
			}
			pending.clear();
		};
	}, []);
	return (run: () => void, ms: number) => {
		const id = setTimeout(() => {
			timers.current.delete(id);
			run();
		}, ms);
		timers.current.add(id);
	};
}
