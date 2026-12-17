import { hybridRank } from "@convex-dev/rag";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx } from "../_generated/server";
import {
	EPISODIC_STATUS,
	ITEM_STATUS,
	REPLY_STATUS,
	rag,
	TOOL_LABEL,
} from "../rag";
import type { MemoryItemTool } from "./itemValidators";
import { keywordTerms } from "./recallRank";

// The episode lane of recall: the raw search over one user's personal
// namespace. Only the memory gate calls it (`memory/gate.ts`), which decides
// whether to search at all and screens what comes back.

/** Key prefix of a daily-quote reply's episode: `reply:<quoteId>` (ADR 0007). */
export const REPLY_KEY_PREFIX = "reply:";

/** Key prefix of a memory item's entry: `item:<memory_items id>` (#1078). */
export const ITEM_KEY_PREFIX = "item:";

/**
 * One episode that informed a reader: composite text for the prompt, RAG key
 * (a sessionId, or `reply:<quoteId>` for a daily-quote reply) for provenance.
 */
export interface EpisodicMatch {
	/**
	 * What they set right since about what this episode taught (#1082): the
	 * episode still says the old claim, so a reader hears this with it.
	 */
	corrected?: string[];
	/**
	 * The memory item of this episode that matched best (#1078), when the
	 * item lane found one. `told`: they said it or confirmed it, so a reader
	 * may voice it; an inferred item only steered the ranking.
	 */
	item?: MatchedItem;
	key: string;
	/**
	 * How well it connects, calibrated from 0 to 1 (`memory/recallRank.ts`):
	 * the same meaning whatever the query. Absent only where a reader passes
	 * on matches it read before #1077.
	 */
	score?: number;
	text: string;
	/** Weak (`isWeak`): a distant match, flagged for the reader, not dropped. */
	weak?: boolean;
}

/** The memory item an episode was found by (#1078). */
export interface MatchedItem {
	text: string;
	told: boolean;
}

/** `MatchedItem`, for the functions a recalled match is passed to. */
export const matchedItemValidator = v.object({
	text: v.string(),
	told: v.boolean(),
});

/**
 * The matches plus how well the best of them actually matched: `score`, the
 * best calibrated score, is what readers tell "connected" from "distant" by;
 * `topScore` is the best raw similarity, kept for refitting the calibration.
 * Both are absent — never zero — when no memory was retained, because "didn't
 * connect" and "scored 0.0" are different facts and only the first is true
 * here.
 *
 * `failed` marks the third fact: the search never ran. A refinement replaces
 * the episodic provenance of the row, so an outage must not be allowed to read
 * as "nothing matched" and wipe the keys the initial pass retrieved.
 */
export interface EpisodicSearch {
	failed?: boolean;
	matches: EpisodicMatch[];
	score?: number;
	/**
	 * The tool items that fit (#1079), best first, when the reader asked for
	 * them: absent otherwise, so a reader that never asks sees no change.
	 */
	tools?: RecalledTool[];
	topScore?: number;
}

/**
 * A tool item recall found (#1079): something that helps them, with when to
 * use it, its steps and how to tell it worked. `told`: they said it helped
 * or chose it (a kit's), so a reader may say so. Ranked by fit and by how
 * well it has helped them; `score` is its calibrated fit alone.
 */
export interface RecalledTool {
	id: Id<"memory_items">;
	score: number;
	text: string;
	told: boolean;
	tool: MemoryItemTool;
	weak: boolean;
}

/**
 * One episode out of the two lanes of recall. `cosine` is the similarity the
 * vector lane gave it, exactly as rag.search returned it (never recomputed or
 * normalised); absent when only the keyword lane found it. `keywordRank` is
 * its place in the keyword lane (0 is first); absent when that lane missed it
 * or didn't run.
 */
export type FusedEpisode = EpisodicMatch & {
	cosine?: number;
	keywordRank?: number;
};

/**
 * The episodes of a user's namespace that match, from two searches run apart
 * and fused by rank (reciprocal rank fusion, the package's `hybridRank`):
 * - by meaning, over `query` (raw text, or the vector already embedded from
 *   it);
 * - by keyword, over the `keywordTerms` of `text` (the raw text beside a
 *   precomputed vector; a text `query` serves when it is absent). This is the
 *   lane that finds a name, an event or a rare word that meaning blurs.
 * Not the package's own `searchType: "hybrid"`: it returns scores by position,
 * which would erase the similarity readers are told the connection by.
 *
 * Best first, one hit per key (the store can hold two entries under one key,
 * one replaced but not yet dropped), with the tokens embedding a text query
 * took, for the memory cost ledger. Throws on an outage of the meaning lane or
 * a missing namespace: the gate turns that into `failed`. A keyword lane that
 * fails leaves meaning alone.
 *
 * The `status` filter is LOAD-BEARING: session episodes carry EPISODIC_STATUS
 * and daily-quote replies REPLY_STATUS, and only the memory profile writer may
 * read replies (docs/adr/0007-replies-reach-the-profile-not-the-mirror.md).
 * Memory items (ITEM_STATUS, #1078) are never an episode.
 *
 * Deliberately no `vectorScoreThreshold`: vector search returns its nearest
 * neighbours however far away they are, and weak memories still reach the
 * reader, flagged rather than filtered out (`memory/recallRank.ts`).
 */
export async function searchEpisodes(
	ctx: ActionCtx,
	args: {
		namespace: string;
		query: string | number[];
		text?: string;
		limit: number;
		replies: boolean;
	}
): Promise<{
	episodes: FusedEpisode[];
	embedTokens: number;
	terms: string[];
}> {
	// Filters are OR'd: episodes, and replies where they are in reach. Never
	// memory items, which share the namespace and have a lane of their own.
	const scope = {
		filters: [
			{ name: "status", value: EPISODIC_STATUS },
			...(args.replies ? [{ name: "status", value: REPLY_STATUS }] : []),
		],
		limit: args.limit,
		namespace: args.namespace,
	};
	const keywordSource =
		args.text ?? (typeof args.query === "string" ? args.query : undefined);
	const terms = keywordSource ? keywordTerms(keywordSource) : [];
	const [byMeaning, byKeyword] = await Promise.all([
		rag.search(ctx, { ...scope, query: args.query }),
		terms.length
			? rag
					.search(ctx, {
						...scope,
						query: terms.join(" "),
						searchType: "text",
					})
					.catch((error: unknown) => {
						console.error("memory keyword search failed", error);
						return null;
					})
			: Promise.resolve(null),
	]);
	// Scores live on the sibling `results` array, joined by entryId.
	const scores = new Map(byMeaning.results.map((r) => [r.entryId, r.score]));
	const hits = new Map<string, FusedEpisode>();
	const meaningKeys = uniqueKeys(byMeaning.entries);
	for (const e of byMeaning.entries) {
		if (e.key !== undefined && !hits.has(e.key)) {
			hits.set(e.key, {
				cosine: scores.get(e.entryId) ?? 0,
				key: e.key,
				text: e.text,
			});
		}
	}
	const keywordKeys = uniqueKeys(byKeyword?.entries ?? []);
	for (const [rank, key] of keywordKeys.entries()) {
		const entry = byKeyword?.entries.find((e) => e.key === key);
		const hit = hits.get(key) ?? { key, text: entry?.text ?? "" };
		hits.set(key, { ...hit, keywordRank: rank });
	}
	return {
		// What embedding a text query cost (a vector query: nothing).
		embedTokens: byMeaning.usage.tokens,
		episodes: hybridRank([meaningKeys, keywordKeys], {
			k: RRF_K,
			weights: [1, 1],
		}).flatMap((key) => {
			const hit = hits.get(key);
			return hit ? [hit] : [];
		}),
		terms,
	};
}

/** Reciprocal rank fusion's damping, `weight / (k + rank)`: 60, the paper's default. */
export const RRF_K = 60;

/** One memory item the item lane found, with its similarity. */
export interface ItemHit {
	cosine: number;
	key: string;
}

/**
 * The item lane of recall (#1078): the memory items of a user's namespace
 * nearest `query` by meaning, best first, with the tokens embedding a text
 * query took. Only the gate calls it; it screens each item and scores each
 * episode by its best item (`recall`).
 */
export async function searchItems(
	ctx: ActionCtx,
	args: { namespace: string; query: string | number[]; limit: number }
): Promise<{ hits: ItemHit[]; embedTokens: number }> {
	const found = await rag.search(ctx, {
		filters: [{ name: "status", value: ITEM_STATUS }],
		limit: args.limit,
		namespace: args.namespace,
		query: args.query,
	});
	const scores = new Map(found.results.map((r) => [r.entryId, r.score]));
	const hits: ItemHit[] = [];
	const seen = new Set<string>();
	for (const e of found.entries) {
		if (e.key?.startsWith(ITEM_KEY_PREFIX) && !seen.has(e.key)) {
			seen.add(e.key);
			hits.push({ cosine: scores.get(e.entryId) ?? 0, key: e.key });
		}
	}
	return { embedTokens: found.usage.tokens, hits };
}

/**
 * The tool items of a user's namespace nearest `query` by meaning (#1079),
 * best first: a search of their own, so facts and people can't crowd them
 * out of the item lane. Only the gate calls it.
 */
export async function searchTools(
	ctx: ActionCtx,
	args: { namespace: string; query: string | number[]; limit: number }
): Promise<{ hits: ItemHit[]; embedTokens: number }> {
	const found = await rag.search(ctx, {
		filters: [{ name: "granularLabel", value: TOOL_LABEL }],
		limit: args.limit,
		namespace: args.namespace,
		query: args.query,
	});
	const scores = new Map(found.results.map((r) => [r.entryId, r.score]));
	const hits: ItemHit[] = [];
	const seen = new Set<string>();
	for (const e of found.entries) {
		if (e.key?.startsWith(ITEM_KEY_PREFIX) && !seen.has(e.key)) {
			seen.add(e.key);
			hits.push({ cosine: scores.get(e.entryId) ?? 0, key: e.key });
		}
	}
	return { embedTokens: found.usage.tokens, hits };
}

/** The keys of search entries in order, each once. */
const uniqueKeys = (entries: { key?: string }[]) => [
	...new Set(entries.flatMap((e) => (e.key === undefined ? [] : [e.key]))),
];
