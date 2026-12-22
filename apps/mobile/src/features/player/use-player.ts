import type { Id } from "@xolace/backend/dataModel";
import { ERROR_CODES } from "@xolace/backend/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { usePostHog } from "posthog-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PaywallSurface } from "@/features/purchases/use-paywall";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { convexErrorCode } from "@/lib/convex-error-code";
import { sendRoute, useNavigationHeld } from "@/lib/navigation-gate";
import {
	type BrowseFrom,
	clearNowPlaying,
	nowPlaying,
	nowPlayingPlayback,
	releaseMiniPlayerAttention,
	retryNowPlaying,
	setNowPlaying,
	togglePlayback,
	useNowPlayingPlayback,
} from "@/lib/now-playing/now-playing-store";
import {
	pickSleep,
	setSleepTimer,
	useSleepTimer,
} from "@/lib/now-playing/sleep-timer";
import type { Player, PlayerClock } from "./player-data";
import {
	playerStatus,
	type Seek,
	settledPosition,
	skipTarget,
	sleepFading,
	sleepPill,
	sleepVoice,
	toPlayerTrack,
	trackAccess,
} from "./player-model";

// biome-ignore lint/style/useConsistentTypeDefinitions: expo-router's useLocalSearchParams needs an index signature, which an interface lacks.
type Params = {
	slug: string;
	from?: BrowseFrom;
	stepId?: Id<"path_steps">;
};

export function usePlayerData(): { player: Player; clock: PlayerClock } {
	const { slug, from, stepId } = useLocalSearchParams<Params>();
	const { status: plus } = usePlusEntitlement();
	const posthog = usePostHog();
	const p = useNowPlayingPlayback(slug);
	// The twig's kindling has ended, so the server refused its track a link. One
	// that's playing plays on (ADR 0021): only a refusal while it's stopped counts.
	// Kept in state, since clearing the track drops the error.
	const refused = convexErrorCode(p.error) === ERROR_CODES.plusRequired;
	const [seenError, setSeenError] = useState<Error | null>(null);
	const [refusedTwig, setRefusedTwig] = useState<string | null>(null);
	if (p.error !== seenError) {
		setSeenError(p.error);
		if (stepId && refused && !p.isPlaying) {
			setRefusedTwig(stepId);
		}
	}
	const access = trackAccess({
		plus,
		refused: stepId !== undefined && stepId === refusedTwig,
		stepId,
	});
	const locked = access === "locked";

	// biome-ignore lint/plugin/no-unreasoned-effect: clears the now-playing track (its store) once it needs Xolace+.
	useEffect(() => {
		if (locked) {
			clearNowPlaying();
		}
	}, [locked]);
	// Plus can lapse while the player sits beneath the app lock: the paywall waits for
	// unlock, and for the player to be on top, since a replace swaps whatever is (#1140).
	// One held and then replaced by another route is sent again when the player is back.
	// Only one is ever pending: the gate can hold before this render sees it.
	const focused = useIsFocused();
	const held = useNavigationHeld();
	const paywallPending = useRef(false);
	// biome-ignore lint/plugin/no-unreasoned-effect: opens the paywall (the router, after unlock) when a focused player's track needs Xolace+.
	useEffect(() => {
		if (!(locked && focused) || held || paywallPending.current) {
			return;
		}
		paywallPending.current = true;
		sendRoute({
			action: "replace",
			href: {
				params: { surface: "browse" satisfies PaywallSurface },
				pathname: "/upgrade",
			},
			onDrop: () => {
				paywallPending.current = false;
			},
			onOpen: () => {
				paywallPending.current = false;
				posthog.capture("browse_paywall_shown", { from: from ?? null, slug });
			},
		});
	}, [locked, focused, held, slug, from, posthog]);

	const playable = access === "open";
	// biome-ignore lint/plugin/no-unreasoned-effect: sets the now-playing track (its store) once it may play.
	useEffect(() => {
		if (playable) {
			setNowPlaying({ from, slug, stepId });
		}
	}, [playable, slug, stepId, from]);
	// biome-ignore lint/plugin/no-unreasoned-effect: releases the mini player's attention (its store) on unmount.
	useEffect(() => releaseMiniPlayerAttention, []);

	const choice = useSleepTimer((t) => t.choice);
	const pill = useSleepTimer(sleepPill);
	const fading = useSleepTimer(sleepFading);
	const voice = useSleepTimer(sleepVoice);
	const slept = useSleepTimer((t) => t.slept);
	const status = playerStatus({
		access,
		error: !!p.error && !(refused && p.track),
		track: p.track,
	});
	const { track, isPlaying, loop, volume, pausedOffline } = p;
	const lastSeek = useRef<Seek | null>(null);

	// biome-ignore lint/plugin/no-manual-memo: PlayerProvider's Context value.
	const player = useMemo((): Player => {
		const live = () =>
			nowPlaying()?.slug === slug ? nowPlayingPlayback() : null;
		const seek = (seconds: number) => {
			lastSeek.current = { at: Date.now(), to: seconds };
			live()?.seekTo(seconds);
		};
		return {
			actions: {
				close: () =>
					router.canGoBack() ? router.back() : router.replace("/(protected)"),
				openCrisisHelp: () => router.push("/crisis-resources"),
				retry: () => retryNowPlaying(),
				seek,
				setRepeat: (on) => live()?.setLoop(on),
				setSleep: (c) => setSleepTimer(pickSleep(c)),
				settled: (position) =>
					settledPosition(position, lastSeek.current, Date.now()),
				setVolume: (v) => live()?.setVolume(v),
				skip: (by) => {
					const pb = live();
					if (!pb) {
						return;
					}
					const settledAt = settledPosition(
						pb.currentTime,
						lastSeek.current,
						Date.now()
					);
					seek(skipTarget(settledAt, by, pb.duration));
				},
				toggle: () => {
					const pb = live();
					if (pb) {
						togglePlayback(pb, posthog);
					}
				},
			},
			state: {
				pausedOffline,
				playing: isPlaying,
				repeat: loop,
				sleep: { choice, fading, pill, voice },
				slept,
				status,
				track: track ? toPlayerTrack(track) : null,
				volume,
			},
		};
	}, [
		slug,
		posthog,
		status,
		track,
		isPlaying,
		loop,
		volume,
		choice,
		pill,
		fading,
		voice,
		slept,
		pausedOffline,
	]);

	return {
		clock: {
			duration: p.duration || track?.durationSec || 0,
			position: p.currentTime,
		},
		player,
	};
}
