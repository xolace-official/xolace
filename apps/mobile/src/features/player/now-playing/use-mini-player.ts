import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { router } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { playSoftPress } from "@/lib/haptics";
import {
	clearNowPlaying,
	togglePlayback,
	useNowPlaying,
	useNowPlayingPlayback,
} from "@/lib/now-playing/now-playing-store";
import {
	clearNowPlayingPiece,
	useNowPlayingPiece,
	usePiecePlayback,
} from "@/lib/now-playing/piece-now-playing";
import {
	clearSlept,
	resetSleepTimer,
	useSleepTimer,
} from "@/lib/now-playing/sleep-timer";
import { PLAYER_COPY } from "../copy";

/** The mini player's art: a library track's thumbnail, or a piece's own cover. */
export type MiniArt = { thumbUrl: string } | { pieceId: string };

export interface MiniPlayer {
	actions: { open: () => void; toggle: () => void; dismiss: () => void };
	state: {
		title: string;
		/** Under the title: the track's family, or "Your piece". */
		kicker: string;
		art: MiniArt;
		isPlaying: boolean;
		sleeping: boolean;
	};
}

/**
 * What the mini player over the tabs shows and does: the library track or
 * the maker's piece that's playing (#1006); null while nothing is loaded.
 */
export function useMiniPlayer(): MiniPlayer | null {
	const sleeping = useSleepTimer((t) => t.choice !== "off");
	const track = useTrackMini(sleeping);
	const piece = usePieceMini(sleeping);
	return track ?? piece;
}

function useTrackMini(sleeping: boolean): MiniPlayer | null {
	const np = useNowPlaying();
	const p = useNowPlayingPlayback();
	const posthog = usePostHog();
	const { track } = p;
	if (!(np && track)) {
		return null;
	}

	const open = () => {
		playSoftPress();
		router.push({
			params: {
				slug: np.slug,
				...(np.stepId && { stepId: np.stepId }),
				...(np.from && { from: np.from }),
			},
			pathname: "/player",
		});
	};
	const toggle = () => {
		playSoftPress();
		togglePlayback(p, posthog);
	};
	const dismiss = () => {
		playSoftPress();
		if (p.isPlaying) {
			p.toggle();
		}
		clearNowPlaying();
	};

	return {
		actions: { dismiss, open, toggle },
		state: {
			art: { thumbUrl: track.thumbUrl },
			isPlaying: p.isPlaying,
			kicker: PLAYER_COPY.family[track.family],
			sleeping,
			title: track.title,
		},
	};
}

function usePieceMini(sleeping: boolean): MiniPlayer | null {
	const np = useNowPlayingPiece();
	const p = usePiecePlayback();
	const piece = useQuery(
		api.pieces.pieces.listen,
		np ? { kitItem: np.kitItem, pieceId: np.pieceId } : "skip"
	);
	if (!(np && p.track)) {
		return null;
	}

	const { label } = np.kitItem ? PLAYER_COPY.kitPiece : PLAYER_COPY.piece;
	const open = () => {
		playSoftPress();
		router.push({
			params: {
				id: np.pieceId,
				...(np.stepId && { stepId: np.stepId }),
				...np.kitItem,
			},
			pathname: "/pieces/[id]",
		});
	};
	const toggle = () => {
		playSoftPress();
		if (!p.isPlaying) {
			clearSlept();
		}
		p.toggle();
	};
	const dismiss = () => {
		playSoftPress();
		if (p.isPlaying) {
			p.toggle();
		}
		clearNowPlayingPiece();
		resetSleepTimer();
	};

	return {
		actions: { dismiss, open, toggle },
		state: {
			art: { pieceId: np.pieceId },
			isPlaying: p.isPlaying,
			kicker: label,
			sleeping,
			title: piece?.title ?? label,
		},
	};
}
