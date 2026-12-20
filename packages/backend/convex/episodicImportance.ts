// @convex-dev/rag has NO in-place importance setter. `entryIsSame` treats an
// importance change as a different entry, so every adjustment re-embeds the
// composite (an embedding call). We therefore keep the running weight in
// `emotional_metadata.episodicImportance`.

export type MemoryFeedback = "confirmed" | "refined" | "gave_up" | "abandoned";

export const DEFAULT_IMPORTANCE = 1;
export const MIN_IMPORTANCE = 0.2;
export const MAX_IMPORTANCE = 1;
export const REPLY_IMPORTANCE = 0.7;

const BUMP = 0.1;
const DECAY = 0.15;

export function importanceDelta(feedback: MemoryFeedback): number {
	switch (feedback) {
		case "confirmed":
			return BUMP;
		case "gave_up":
			return -DECAY;
		default:
			return 0;
	}
}

export function isActionableFeedback(feedback: MemoryFeedback): boolean {
	return importanceDelta(feedback) !== 0;
}

export function adjustImportance(
	current: number | undefined,
	feedback: MemoryFeedback
): number {
	const base = current ?? DEFAULT_IMPORTANCE;
	const next = base + importanceDelta(feedback);
	return Math.min(MAX_IMPORTANCE, Math.max(MIN_IMPORTANCE, next));
}
