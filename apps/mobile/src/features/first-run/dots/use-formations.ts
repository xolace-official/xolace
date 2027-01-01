import { useEffect } from "react";
import { useSharedValue } from "react-native-reanimated";
import { formation, SHAPE, type Shape } from "./formations";

/** In the order the first run shows them, so each is ready before it's needed. */
const ORDER: readonly Shape[] = [
	SHAPE.wordmark,
	SHAPE.flux,
	SHAPE.beside,
	SHAPE.tangle,
	SHAPE.wornOut,
	SHAPE.vent,
	SHAPE.crowd,
	SHAPE.pair,
];

/**
 * The dots' pictures, handed to the UI thread one per task so that laying them out never
 * holds up a tap.
 */
export function useFormations() {
	const forms = useSharedValue<(Float32Array | null)[]>(ORDER.map(() => null));
	// biome-ignore lint/plugin/no-unreasoned-effect: lays out the dot pictures on timers and hands each to a UI-thread shared value.
	useEffect(() => {
		let id: ReturnType<typeof setTimeout>;
		const load = (n: number) => {
			const shape = ORDER[n];
			if (shape === undefined) {
				return;
			}
			const form = formation(shape);
			forms.modify((all) => {
				"worklet";
				all[shape] = form;
				return all;
			});
			id = setTimeout(load, 0, n + 1);
		};
		load(0);
		return () => clearTimeout(id);
	}, [forms]);
	return forms;
}
