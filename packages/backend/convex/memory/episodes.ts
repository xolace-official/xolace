import { hybridRank } from "@convex-dev/rag";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx } from "../_generated/server";
import { kitsEnabled } from "../kits/switch";
import {
	EPISODIC_STATUS,
	ITEM_STATUS,
	KIT_TOOL_LABEL,
	REPLY_STATUS,
	rag,
	TOOL_LABEL,
} from "../rag";
import type { MemoryItemTool } from "./itemValidators";
import { keywordTerms } from "./recallRank";

export const REPLY_KEY_PREFIX = "reply:";

export const ITEM_KEY_PREFIX = "item:";

export interface EpisodicMatch {
	corrected?: string[];
	item?: MatchedItem;
	key: string;
	score?: number;
	text: string;
	weak?: boolean;
}

export interface MatchedItem {
	text: string;
	told: boolean;
}

export const matchedItemValidator = v.object({
	text: v.string(),
	told: v.boolean(),
});

export interface EpisodicSearch {
	failed?: boolean;
	matches: EpisodicMatch[];
	score?: number;
	tools?: RecalledTool[];
	topScore?: number;
}

export interface RecalledTool {
	id: Id<"memory_items">;
	score: number;
	text: string;
	told: boolean;
	tool: MemoryItemTool;
	weak: boolean;
}

export type FusedEpisode = EpisodicMatch & {
	cosine?: number;
	keywordRank?: number;
};

/**
 * Not the package's own `searchType: "hybrid"`: it returns scores by position,
 * which would erase the similarity readers are told the connection by.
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
	// Filters are OR'd: episodes, and replies where they are in reach.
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

export const RRF_K = 60;

export interface ItemHit {
	cosine: number;
	key: string;
}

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
 * Tools that fit a query. Kit tools have their own label (#1250): `lane`
 * picks their own, kit tools, or both, and with kits off no kit tool takes
 * one of the `limit` places.
 */
export async function searchTools(
	ctx: ActionCtx,
	args: {
		namespace: string;
		query: string | number[];
		limit: number;
		lane?: "own" | "kit";
	}
): Promise<{ hits: ItemHit[]; embedTokens: number }> {
	const labels = [
		...(args.lane === "kit" ? [] : [TOOL_LABEL]),
		...(args.lane !== "own" && kitsEnabled() ? [KIT_TOOL_LABEL] : []),
	];
	if (labels.length === 0) {
		return { embedTokens: 0, hits: [] };
	}
	const found = await rag.search(ctx, {
		filters: labels.map((value) => ({ name: "granularLabel", value })),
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

const uniqueKeys = (entries: { key?: string }[]) => [
	...new Set(entries.flatMap((e) => (e.key === undefined ? [] : [e.key]))),
];
