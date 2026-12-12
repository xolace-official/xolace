import type { ActionCtx } from "../_generated/server";
import { EPISODIC_STATUS, rag } from "../rag";

// The episode lane of recall: the raw search over one user's personal
// namespace. Only the memory gate calls it (`memory/gate.ts`), which decides
// whether to search at all and screens what comes back.

/** Key prefix of a daily-quote reply's episode: `reply:<quoteId>` (ADR 0007). */
export const REPLY_KEY_PREFIX = "reply:";

/**
 * One episode that informed a reader: composite text for the prompt, RAG key
 * (a sessionId, or `reply:<quoteId>` for a daily-quote reply) for provenance.
 */
export type EpisodicMatch = { text: string; key: string };

/**
 * The matches plus how well the best of them actually matched. `topScore` is
 * absent — never zero — when no memory was retained, because "didn't connect"
 * and "scored 0.0" are different facts and only the first is true here.
 *
 * `failed` marks the third fact: the search never ran. A refinement replaces
 * the episodic provenance of the row, so an outage must not be allowed to read
 * as "nothing matched" and wipe the keys the initial pass retrieved.
 */
export type EpisodicSearch = {
	matches: EpisodicMatch[];
	topScore?: number;
	failed?: boolean;
};

/** A raw search hit with the score rag.search gave it. */
export type ScoredEpisode = EpisodicMatch & { score: number };

/**
 * The nearest episodes in a user's namespace, best first, scores as rag.search
 * returned them (never recomputed or normalised), and the tokens embedding a
 * text query took, for the memory cost ledger. Throws on an outage or a
 * missing namespace: the gate turns that into `failed`.
 *
 * The `status` filter is LOAD-BEARING: session episodes carry EPISODIC_STATUS
 * and daily-quote replies REPLY_STATUS, and only the memory profile writer may
 * read replies (docs/adr/0007-replies-reach-the-profile-not-the-mirror.md).
 *
 * Deliberately no `vectorScoreThreshold`: vector search returns its nearest
 * neighbours however far away they are, so the score is the only thing that
 * says whether memory connected — weak memories still reach the articulator,
 * which flags them rather than filtering them out.
 */
export async function searchEpisodes(
	ctx: ActionCtx,
	args: {
		namespace: string;
		query: string | number[];
		limit: number;
		replies: boolean;
	}
): Promise<{ episodes: ScoredEpisode[]; embedTokens: number }> {
	const { entries, results, usage } = await rag.search(ctx, {
		...(args.replies
			? {}
			: { filters: [{ name: "status", value: EPISODIC_STATUS }] }),
		limit: args.limit,
		namespace: args.namespace,
		query: args.query,
	});
	// Scores live on the sibling `results` array, joined by entryId.
	const scores = new Map(results.map((r) => [r.entryId, r.score]));
	return {
		// What embedding a text query cost (a vector query: nothing).
		embedTokens: usage.tokens,
		episodes: entries.flatMap((e) =>
			e.key === undefined
				? []
				: [{ key: e.key, score: scores.get(e.entryId) ?? 0, text: e.text }]
		),
	};
}
