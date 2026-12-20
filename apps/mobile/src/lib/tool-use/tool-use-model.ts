/**
 * Which tool a finish marks used (#1234). Opening a kit item (later, any tool)
 * records the tool it came from; the content's own finishing point (an exercise
 * finished, a read finished, a track listened past the threshold…) marks that tool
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
