import { useAudioPlayer } from "expo-audio";
import { useEffect, useRef } from "react";
import {
	claimAmbientSession,
	holdsAudioFocus,
	releaseAudioFocus,
} from "@/lib/audio/session";

const VOLUME = 0.6;

export function useAmbientSound(url: string | undefined, plays: boolean) {
	const player = useAudioPlayer(url ? { uri: url } : null);
	const focus = useRef(null);

	// biome-ignore lint/plugin/no-unreasoned-effect: sets the native player's looping and volume.
	useEffect(() => {
		player.loop = true;
		player.volume = VOLUME;
	}, [player]);

	// biome-ignore lint/plugin/no-unreasoned-effect: plays or pauses the ambient sound (the native player and audio session).
	useEffect(() => {
		if (!(plays && url)) {
			player.pause();
			return;
		}
		let live = true;
		claimAmbientSession(focus, () => player.pause())
			.then(() => {
				if (live && holdsAudioFocus(focus)) {
					player.play();
				}
			})
			.catch((err: unknown) => {
				console.error("[quotes] ambient sound failed:", err);
			});
		return () => {
			live = false;
		};
	}, [plays, url, player]);

	// biome-ignore lint/plugin/no-unreasoned-effect: releases the audio focus on unmount.
	useEffect(
		() => () => {
			releaseAudioFocus(focus);
		},
		[]
	);
}
