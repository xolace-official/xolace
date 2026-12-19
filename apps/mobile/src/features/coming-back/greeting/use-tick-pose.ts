import { useEffect, useEffectEvent, useRef } from "react";

interface Args {
	glad: () => void;
	gladMs: number;
	rest: () => void;
	tickKey: number;
}

/**
 * A ticked row makes the face glad, then it settles back to rest. Only a new tick restarts that:
 * the face's callbacks change with the motion setting, and must not cancel the way back to rest.
 */
export function useTickPose({ tickKey, glad, rest, gladMs }: Args) {
	const seen = useRef(tickKey);
	const onTick = useEffectEvent(glad);
	const onRest = useEffectEvent(rest);
	// biome-ignore lint/plugin/no-unreasoned-effect: poses the Xolace face (its engine) for a new tick, and a timer rests it.
	useEffect(() => {
		if (tickKey === seen.current) {
			return;
		}
		seen.current = tickKey;
		onTick();
		const id = setTimeout(onRest, gladMs);
		return () => clearTimeout(id);
	}, [tickKey, gladMs]);
}
