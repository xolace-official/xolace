import type { Id } from "@xolace/backend/dataModel";
import { useEffect } from "react";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import {
	clearNowPlaying,
	useNowPlaying,
	useNowPlayingAttempt,
} from "@/lib/now-playing/now-playing-store";
import {
	clearNowPlayingPiece,
	type KitItemRef,
	useNowPlayingPiece,
	useNowPlayingPieceAttempt,
} from "@/lib/now-playing/piece-now-playing";
import { useNowPlayingAudio } from "./use-now-playing-audio";
import { usePieceSound } from "./use-piece-sound";

/**
 * What's playing, kept above every screen so it plays on after its player
 * closes: a library track (Plus only) or a piece, theirs or a kit's (#1006),
 * never both.
 */
export function NowPlayingHost() {
	const np = useNowPlaying();
	const attempt = useNowPlayingAttempt();
	const piece = useNowPlayingPiece();
	const pieceAttempt = useNowPlayingPieceAttempt();
	const lapsed = usePlusEntitlement().status === "free";
	// biome-ignore lint/plugin/no-unreasoned-effect: clears the now-playing track (its store) on unmount.
	useEffect(() => clearNowPlaying, []);
	// biome-ignore lint/plugin/no-unreasoned-effect: clears the now-playing piece (its store) on unmount.
	useEffect(() => clearNowPlayingPiece, []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: np retriggers the clear: a track opened while lapsed is cleared too.
	// biome-ignore lint/plugin/no-unreasoned-effect: clears the now-playing track (its store) once Xolace+ has lapsed.
	useEffect(() => {
		if (lapsed) {
			clearNowPlaying();
		}
	}, [lapsed, np]);
	if (np) {
		return (
			<Runner
				key={`${np.slug}:${attempt}`}
				preview={np.preview === true}
				slug={np.slug}
				stepId={np.stepId}
			/>
		);
	}
	return piece ? (
		<PieceRunner
			attempt={pieceAttempt}
			// A retry is a new sound: the failed one never gets the play.
			key={`${piece.pieceId}:${pieceAttempt}`}
			kitItem={piece.kitItem}
			pieceId={piece.pieceId}
			stepId={piece.stepId}
		/>
	) : null;
}

function Runner({
	slug,
	stepId,
	preview,
}: {
	slug: string;
	stepId?: Id<"path_steps">;
	preview: boolean;
}) {
	useNowPlayingAudio(slug, stepId, preview);
	return null;
}

function PieceRunner({
	pieceId,
	attempt,
	kitItem,
	stepId,
}: {
	pieceId: Id<"pieces">;
	attempt: number;
	kitItem?: KitItemRef;
	stepId?: Id<"path_steps">;
}) {
	usePieceSound(pieceId, attempt, { kitItem, stepId });
	return null;
}
