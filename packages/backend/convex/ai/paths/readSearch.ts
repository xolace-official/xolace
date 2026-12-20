import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { type ActionCtx, internalQuery } from "../../_generated/server";
import { readRow } from "../../library/reads";
import { bestScoreByKey } from "../helpers/namespaceIndex";
import { LIBRARY_NAMESPACE } from "../library/embed";
import { type BindEntry, SIMILARITY_FLOOR } from "./bind";

const SEARCH_LIMIT = 30;

export interface ReadHit {
	entryId: Id<"library_entries">;
	similarity: number;
}

export async function searchReads(
	ctx: ActionCtx,
	vector: number[]
): Promise<ReadHit[] | null> {
	try {
		const best = await bestScoreByKey(
			ctx,
			LIBRARY_NAMESPACE,
			vector,
			SEARCH_LIMIT
		);
		return [...best].map(([key, similarity]) => ({
			entryId: key as Id<"library_entries">,
			similarity,
		}));
	} catch {
		return null;
	}
}

export const resolveHits = internalQuery({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		hits: v.array(
			v.object({ entryId: v.id("library_entries"), similarity: v.number() })
		),
	},
	handler: async (ctx, { emotionalProfileId, hits }): Promise<BindEntry[]> => {
		const entries: BindEntry[] = [];
		for (const { entryId, similarity } of hits) {
			const entry = await ctx.db.get("library_entries", entryId);
			if (!entry?.active) {
				continue;
			}
			if (
				(await readRow(ctx, emotionalProfileId, entryId))?.finishedAt !==
				undefined
			) {
				continue;
			}
			entries.push({
				emotions: [],
				lifeAreas: [],
				similarity,
				slug: entry.slug,
			});
		}
		return entries;
	},
	returns: v.array(
		v.object({
			emotions: v.array(v.string()),
			lifeAreas: v.array(v.string()),
			similarity: v.optional(v.number()),
			slug: v.string(),
		})
	),
});

export async function readCandidates(
	ctx: ActionCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	sessionId: Id<"sessions">,
	vector: number[] | null | undefined,
	facetEntries: BindEntry[]
): Promise<{
	entries: BindEntry[];
	search: "ran" | "failed" | "skipped";
	topScore?: number;
	fallback: boolean;
}> {
	if (vector === undefined) {
		return { entries: facetEntries, fallback: true, search: "skipped" };
	}
	let close: BindEntry[] | null = null;
	try {
		const hits = vector === null ? null : await searchReads(ctx, vector);
		if (hits !== null) {
			close =
				hits.length > 0
					? await ctx.runQuery(internal.ai.paths.readSearch.resolveHits, {
							emotionalProfileId,
							hits,
						})
					: [];
		}
	} catch {
		// close stays null: same as a failed embed.
	}
	if (close === null) {
		console.error("kindling: read search failed, binding on facets", {
			sessionId,
		});
		return { entries: facetEntries, fallback: true, search: "failed" };
	}
	const bySlug = new Map(facetEntries.map((e) => [e.slug, e]));
	for (const e of close) {
		bySlug.set(e.slug, {
			...e,
			...bySlug.get(e.slug),
			similarity: e.similarity,
		});
	}
	const closeScores = close.flatMap((e) =>
		e.similarity === undefined ? [] : [e.similarity]
	);
	const topScore =
		closeScores.length > 0 ? Math.max(...closeScores) : undefined;
	return {
		entries: [...bySlug.values()],
		fallback: topScore === undefined || topScore < SIMILARITY_FLOOR.read,
		search: "ran",
		topScore,
	};
}
