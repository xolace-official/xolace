import { useIsFocused } from "expo-router/react-navigation";
import { useEffect } from "react";
import { announce } from "@/lib/announce";
import type { Said, Standing } from "./said";

/** Tells a screen reader what has changed in the chat, once it is in front. After `useArrivals`. */
export function useSaid(said: Said, standing: Omit<Standing, "inFront">) {
	const inFront = useIsFocused();
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the screen reader (VoiceOver, TalkBack) what the server changed. On every render, since `said` alone knows whether anything is left to say.
	useEffect(() => {
		for (const line of said.next({ ...standing, inFront })) {
			announce(...line);
		}
	});
}
