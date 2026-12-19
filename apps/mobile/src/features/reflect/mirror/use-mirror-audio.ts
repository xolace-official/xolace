import { api } from "@xolace/backend/convex/_generated/api";
import type { Id } from "@xolace/backend/convex/_generated/dataModel";
import { useQuery } from "convex/react";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { type RefObject, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import {
	claimAudioSession,
	holdsAudioFocus,
	releaseAudioFocus,
} from "@/lib/audio/session";

const canPlay = (focus: RefObject<unknown>) =>
	AppState.currentState === "active" && holdsAudioFocus(focus);

interface UseMirrorAudioReturn {
	isLoading: boolean;
	isPlaying: boolean;
	isReady: boolean;
	toggle: () => void;
}

export function useMirrorAudio(
	sessionId: Id<"sessions"> | null
): UseMirrorAudioReturn {
	const audioUrl = useQuery(
		api.sessions.getMirrorAudioUrl,
		sessionId ? { sessionId } : "skip"
	);

	// The native player is only built on the first tap: `new AudioPlayer(url)` loads
	// the file synchronously during render, and most mirrors are never played.
	const [activated, setActivated] = useState(false);
	const player = useAudioPlayer(activated ? (audioUrl ?? null) : null);
	const status = useAudioPlayerStatus(player);
	const awaitingFirstPlay = useRef<boolean>(false);
	const focus = useRef(null);

	const isReady = !!audioUrl;

	// biome-ignore lint/plugin/no-unreasoned-effect: claims the audio session and plays the mirror (the audio player) once it's loaded, and releases it on cleanup.
	useEffect(() => {
		if (!(awaitingFirstPlay.current && status.isLoaded)) {
			return;
		}
		awaitingFirstPlay.current = false;
		let cancelled = false;
		claimAudioSession(focus, () => player.pause())
			.then(() => {
				if (!cancelled && canPlay(focus)) {
					player.play();
				}
			})
			.catch((e) => console.error("[useMirrorAudio] first play failed:", e));
		return () => {
			cancelled = true;
			releaseAudioFocus(focus);
		};
	}, [status.isLoaded, player]);

	// `background`, not `inactive`, so Control Center or a banner doesn't cut it off.
	// biome-ignore lint/plugin/no-unreasoned-effect: pauses the mirror (the audio player) when the app goes to the background (AppState).
	useEffect(() => {
		const sub = AppState.addEventListener("change", (state) => {
			if (state === "background") {
				player.pause();
			}
		});
		return () => sub.remove();
	}, [player]);

	const toggle = async () => {
		if (!(isReady && audioUrl)) {
			return;
		}
		if (!activated) {
			awaitingFirstPlay.current = true;
			setActivated(true);
			return;
		}
		if (!status.isLoaded) {
			return;
		}
		try {
			if (status.playing) {
				player.pause();
			} else {
				await claimAudioSession(focus, () => player.pause());
				if (!canPlay(focus)) {
					return;
				}
				if (status.didJustFinish) {
					player.seekTo(0);
				}
				player.play();
			}
		} catch (e) {
			console.error("[useMirrorAudio] toggle failed:", e);
		}
	};

	return {
		isLoading: !!sessionId && audioUrl === undefined,
		isPlaying: status.playing,
		isReady,
		toggle,
	};
}
