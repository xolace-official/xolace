import { useEffect } from "react";
import { useGoneStore } from "./gone-store";

export function GoneHost() {
	const clear = useGoneStore((s) => s.clear);
	// biome-ignore lint/plugin/no-unreasoned-effect: clears the gone-cards store on unmount.
	useEffect(() => clear, [clear]);
	return null;
}
