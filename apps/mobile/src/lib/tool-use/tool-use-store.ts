import { create } from "zustand";
import { nowPlaying } from "@/lib/now-playing/now-playing-store";
import { nowPlayingPiece } from "@/lib/now-playing/piece-now-playing";
import {
	afterSoundStopped,
	keptOnReturn,
	type ToolInUse,
} from "./tool-use-model";

/**
 * The tool whose content is open right now, if a tool opened it. In memory only:
 * a finish after the app restarts marks nothing, which is the safe side.
 */
export const useToolInUse = create<{ inUse: ToolInUse | null }>(() => ({
	inUse: null,
}));

/** A tool opened its content: its finish may mark it used. */
export function openedFromTool(inUse: Omit<ToolInUse, "at">) {
	useToolInUse.setState({ inUse: { ...inUse, at: Date.now() } });
}

/** They're back where the tool was opened from (`keptOnReturn`). */
export function leftToolContent() {
	useToolInUse.setState(({ inUse }) => ({ inUse: keptOnReturn(inUse) }));
}

/** This track's player closed without marking its tool (`afterSoundStopped`). */
export function trackStopped(slug: string) {
	useToolInUse.setState(({ inUse }) => ({
		inUse: afterSoundStopped(
			inUse,
			{ key: slug, kind: "track" },
			nowPlaying()?.slug
		),
	}));
}

/** The same for a kit's piece (#1239). */
export function pieceStopped(pieceId: string) {
	useToolInUse.setState(({ inUse }) => ({
		inUse: afterSoundStopped(
			inUse,
			{ key: pieceId, kind: "piece" },
			nowPlayingPiece()?.pieceId
		),
	}));
}
