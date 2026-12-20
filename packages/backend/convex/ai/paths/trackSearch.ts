import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import {
	type ActionCtx,
	internalAction,
	internalMutation,
	internalQuery,
} from "../../_generated/server";
import { bestScoreByKey, syncKey } from "../helpers/namespaceIndex";
import { type BindTrack, REFRAME_SERIES, SIMILARITY_FLOOR } from "./bind";

const ns = (scope: string) => `track:${scope}`;

export const trackNamespaces = (
	t: Pick<BindTrack, "topic" | "secondaryTopic" | "series">
) => [
	ns(t.topic),
	...(t.secondaryTopic ? [ns(t.secondaryTopic)] : []),
	...(t.series === REFRAME_SERIES ? [ns(REFRAME_SERIES)] : []),
];

export function namespaceFor(actionType: string): string | null {
	if (actionType === "episode_reframe") {
		return ns(REFRAME_SERIES);
	}
	return actionType.startsWith("audio_topic_") ||
		actionType.startsWith("music_topic_")
		? ns(actionType)
		: null;
}

export function trackIndexText(
	t: Pick<
		Doc<"audio_tracks">,
		"family" | "sound" | "title" | "tags" | "transcript" | "whatItsFor"
	>
): string {
	if (t.family === "support" && t.transcript) {
		return t.transcript;
	}
	const music = t.family === "music";
	return [
		t.title,
		t.tags.join(", "),
		music && t.whatItsFor,
		music && t.sound?.heard,
		music && t.sound?.lyrics,
	]
		.filter((s): s is string => !!s)
		.join("\n\n");
}

export const indexSignature = (t: Doc<"audio_tracks">) =>
	JSON.stringify([t.active, trackNamespaces(t), trackIndexText(t)]);

export const trackForIndex = internalQuery({
	args: { trackId: v.id("audio_tracks") },
	handler: async (ctx, { trackId }) => {
		const t = await ctx.db.get("audio_tracks", trackId);
		if (!t) {
			return null;
		}
		return {
			namespaces: trackNamespaces(t),
			slug: t.slug,
			text: t.active ? trackIndexText(t) : null,
		};
	},
	returns: v.union(
		v.object({
			namespaces: v.array(v.string()),
			slug: v.string(),
			text: v.union(v.string(), v.null()),
		}),
		v.null()
	),
});

export const indexTrack = internalAction({
	args: {
		previousNamespaces: v.optional(v.array(v.string())),
		trackId: v.id("audio_tracks"),
	},
	handler: async (ctx, { trackId, previousNamespaces = [] }) => {
		const t = await ctx.runQuery(internal.ai.paths.trackSearch.trackForIndex, {
			trackId,
		});
		if (!t) {
			return null;
		}
		const stale = previousNamespaces.filter((n) => !t.namespaces.includes(n));
		for (const [namespace, text] of [
			...stale.map((n) => [n, null] as const),
			...t.namespaces.map((n) => [n, t.text] as const),
		]) {
			try {
				await syncKey(ctx, namespace, t.slug, text);
			} catch (e) {
				console.error("track index: embed failed", {
					namespace,
					slug: t.slug,
					trackId,
				});
				throw e;
			}
		}
		return null;
	},
	returns: v.null(),
});

export const setTrackActive = internalMutation({
	args: { active: v.boolean(), slug: v.string() },
	handler: async (ctx, { slug, active }) => {
		const existing = await ctx.db
			.query("audio_tracks")
			.withIndex("by_slug", (q) => q.eq("slug", slug))
			.unique();
		if (!existing) {
			throw new ConvexError(
				`setTrackActive: no audio_tracks row for slug "${slug}"`
			);
		}
		await ctx.db.patch("audio_tracks", existing._id, { active });
		await ctx.scheduler.runAfter(0, internal.ai.paths.trackSearch.indexTrack, {
			trackId: existing._id,
		});
		return null;
	},
	returns: v.null(),
});

const SEARCH_LIMIT = 100;

export const trackSearchLogValidator = v.object({
	actionType: v.string(),
	fallback: v.boolean(),
	search: v.union(v.literal("ran"), v.literal("failed")),
	topScore: v.optional(v.number()),
});
export type TrackSearchLog = Infer<typeof trackSearchLogValidator>;

export async function scoreTracks(
	ctx: ActionCtx,
	vector: () => Promise<number[] | null>,
	actionTypes: string[],
	tracks: BindTrack[],
	sessionId: Id<"sessions">
): Promise<{ tracks: BindTrack[]; logs: TrackSearchLog[] }> {
	const best = new Map<string, number>();
	const logs: TrackSearchLog[] = [];
	const searches = await Promise.all(
		[...new Set(actionTypes)].flatMap((actionType) => {
			const namespace = namespaceFor(actionType);
			if (namespace === null) {
				return [];
			}
			return [
				vector()
					.then((embedding) =>
						embedding === null ? null : search(ctx, embedding, namespace)
					)
					.then((scores) => ({ actionType, namespace, scores })),
			];
		})
	);
	for (const { actionType, namespace, scores } of searches) {
		if (scores === null) {
			console.error("kindling: track search failed, binding on tags", {
				actionType,
				sessionId,
			});
			logs.push({ actionType, fallback: true, search: "failed" });
			continue;
		}
		const inTopic = tracks.flatMap((t) => {
			const score = scores.get(t.slug);
			return score !== undefined && trackNamespaces(t).includes(namespace)
				? [{ score, slug: t.slug }]
				: [];
		});
		for (const { score, slug } of inTopic) {
			best.set(
				slug,
				Math.max(best.get(slug) ?? Number.NEGATIVE_INFINITY, score)
			);
		}
		const topScore =
			inTopic.length > 0
				? Math.max(...inTopic.map(({ score }) => score))
				: undefined;
		logs.push({
			actionType,
			fallback: topScore === undefined || topScore < SIMILARITY_FLOOR.track,
			search: "ran",
			topScore,
		});
	}
	return {
		logs,
		tracks: tracks.map((t) =>
			best.has(t.slug) ? { ...t, similarity: best.get(t.slug) } : t
		),
	};
}

async function search(
	ctx: ActionCtx,
	vector: number[],
	namespace: string
): Promise<Map<string, number> | null> {
	try {
		return await bestScoreByKey(ctx, namespace, vector, SEARCH_LIMIT);
	} catch {
		return null;
	}
}
