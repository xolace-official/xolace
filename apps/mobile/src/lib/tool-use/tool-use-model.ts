/**
 * Which tool a finish marks used (#1234). Opening a kit item (later, any tool)
 * records the tool it came from; the content's own finishing point (an exercise
 * finished, a read finished, a track or piece listened past the threshold…) marks that tool
 * used through `memory.tools.markUsed`. Opening alone never does. Pure: no React,
 * no Convex.
 */

/** What a tool opens, as the server's `opens.kind`. */
export type OpensKind =
	| "exercise"
	| "track"
	| "read"
	| "xolacer"
	| "piece"
	| "vent"
	| "reflection";

export interface ToolInUse {
	/** When it was opened, ms. */
	at: number;
	/** The content's key (exercise title, track or read slug, specialty); none for a vent or reflection. */
	key?: string;
	kind: OpensKind;
	toolId: string;
}

/** What just finished: its kind, and its key where the finishing point knows it. */
export interface Finished {
	key?: string;
	kind: OpensKind;
}

/** A finish counts for the tool opened in the last two hours, no later. */
export const TOOL_IN_USE_MS = 2 * 60 * 60 * 1000;

/**
 * Whether this finish is the opened tool's: same kind, the same key when both
 * know one, and within the window.
 */
export function finishes(
	inUse: ToolInUse | null,
	done: Finished,
	now: number
): inUse is ToolInUse {
	if (!inUse || inUse.kind !== done.kind) {
		return false;
	}
	if (now - inUse.at > TOOL_IN_USE_MS || now < inUse.at) {
		return false;
	}
	return (
		inUse.key === undefined || done.key === undefined || inUse.key === done.key
	);
}

/**
 * Back where the tool was opened from: what stays in use. A track or a piece
 * plays on in the mini player, so it keeps its tool until its playback marks it or stops;
 * anything else was left unfinished, so a later finish of its kind isn't the
 * tool's.
 */
export function keptOnReturn(inUse: ToolInUse | null): ToolInUse | null {
	return inUse && isSound(inUse.kind) ? inUse : null;
}

/** What plays on after its screen closes. */
type SoundKind = "track" | "piece";
const isSound = (kind: OpensKind): kind is SoundKind =>
	kind === "track" || kind === "piece";

/**
 * A track's or piece's player closed: a tool that opened it is no longer in
 * use, unless the same one still plays (a retry remounts its player).
 */
export function afterSoundStopped(
	inUse: ToolInUse | null,
	stopped: { key: string; kind: SoundKind },
	playing: string | undefined
): ToolInUse | null {
	if (playing === stopped.key || inUse?.kind !== stopped.kind) {
		return inUse;
	}
	return inUse.key === undefined || inUse.key === stopped.key ? null : inUse;
}
