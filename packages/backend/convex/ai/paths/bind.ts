import type { Doc } from "../../_generated/dataModel";
import { freeEmotionFamily } from "../../lib/understandingVocab";
import { CATALOG_BY_KEY, TOPIC_PREFIX } from "./catalog";
import { isTryThis } from "./tryThis";

export type BindTrack = Pick<
	Doc<"audio_tracks">,
	"slug" | "family" | "topic" | "secondaryTopic" | "tags" | "active" | "series"
> & {
	similarity?: number;
};

export interface BindUnderstanding {
	compoundingTags?: string[];
	lastOfferedSlugs?: string[];
	previousTrackSlugs?: string[];
	primaryEmotion: string;
	reofferSlugs?: string[];
	secondaryEmotion?: string;
	skippedSlugs?: string[];
	suggestedSpecialty: Doc<"emotional_metadata">["suggestedSpecialty"];
	thematicTags: string[];
}

export interface BindEntry {
	emotions: string[];
	lifeAreas: string[];
	similarity?: number;
	slug: string;
}

export const SIMILARITY_FLOOR = {
	exercise: 0.3,
	read: 0.3,
	track: 0.3,
	xolacer: 0.3,
} as const;

export const similarityBand = (score: number) => Math.floor(score * 20);

export type BoundParams =
	| { slug: string }
	| { exercise: string }
	| { specialty: string };

export const REFRAME_SERIES = "reality-not-false-hope";

export const isTrackTwig = (actionType: string) =>
	TOPIC_PREFIX.test(actionType) || actionType === "episode_reframe";

function narrow<T>(pool: readonly T[], keep: (t: T) => boolean): readonly T[] {
	const kept = pool.filter(keep);
	return kept.length > 0 ? kept : pool;
}

export const slugKey = (actionType: string, slug: string) =>
	`${actionType}:${slug}`;

function hashSeed(seed: string): number {
	let h = 2_166_136_261;
	for (let i = 0; i < seed.length; i++) {
		h ^= seed.charCodeAt(i);
		h = Math.imul(h, 16_777_619);
	}
	return h >>> 0;
}

export function bindTwig(
	actionType: string,
	u: BindUnderstanding,
	tracks: readonly BindTrack[],
	entries: readonly BindEntry[] = []
): BoundParams | null {
	return bindTwigFit(actionType, u, tracks, entries)?.params ?? null;
}

export interface BoundFit {
	loose?: true;
	params: BoundParams;
}

export function bindTwigFit(
	actionType: string,
	u: BindUnderstanding,
	tracks: readonly BindTrack[],
	entries: readonly BindEntry[] = []
): BoundFit | null {
	const fit = (params: BoundParams | null) => (params ? { params } : null);
	switch (actionType) {
		case "read":
			return fit(bindEntry(u, entries));
		case "breathing":
			return fit({ exercise: "sit-with-this" });
		case "bridge":
			return fit({ exercise: "trusted-bridge" });
		case "xolacer":
			return fit(
				u.suggestedSpecialty ? { specialty: u.suggestedSpecialty } : null
			);
		default:
			if (isTryThis(actionType)) {
				return fit(
					CATALOG_BY_KEY.has(actionType) ? { exercise: actionType } : null
				);
			}
			return bindTrack(actionType, u, tracks);
	}
}

function bindTrack(
	actionType: string,
	u: BindUnderstanding,
	tracks: readonly BindTrack[]
): BoundFit | null {
	const entry = CATALOG_BY_KEY.get(actionType);
	if (!entry) {
		return null;
	}

	const family = actionType.startsWith("music_topic_") ? "music" : "support";
	const inTopic = tracks.filter(
		(t) =>
			t.active &&
			t.family === family &&
			(actionType === "episode_reframe"
				? t.series === REFRAME_SERIES
				: t.topic === actionType || t.secondaryTopic === actionType)
	);
	if (inTopic.length === 0) {
		return null;
	}
	const candidates = narrow(
		inTopic,
		(t) =>
			!(
				u.lastOfferedSlugs?.includes(slugKey(actionType, t.slug)) ||
				u.previousTrackSlugs?.includes(t.slug)
			)
	);

	const close = candidates.filter(
		(t): t is BindTrack & { similarity: number } =>
			t.similarity !== undefined && t.similarity >= SIMILARITY_FLOOR.track
	);
	if (close.length > 0) {
		return {
			params: pickSeeded(
				actionType,
				close,
				(t) => similarityBand(t.similarity),
				u
			),
		};
	}

	const wanted = new Set([
		...understoodEmotions(u),
		...u.thematicTags,
		...(u.compoundingTags ?? []),
		...entry.emotions,
		...entry.themes,
	]);
	const score = (t: BindTrack) =>
		t.tags.filter((tag) => wanted.has(tag)).length;

	const params = pickSeeded(actionType, candidates, score, u);
	return family === "music" ? { loose: true, params } : { params };
}

function bindEntry(
	u: BindUnderstanding,
	entries: readonly BindEntry[]
): { slug: string } | null {
	const close = entries.filter(
		(e): e is BindEntry & { similarity: number } =>
			e.similarity !== undefined && e.similarity >= SIMILARITY_FLOOR.read
	);
	if (close.length > 0) {
		return pickSeeded("read", close, (e) => similarityBand(e.similarity), u);
	}
	const emotions = new Set(understoodEmotions(u));
	const areas = new Set(u.thematicTags);
	const score = (e: BindEntry) =>
		e.emotions.filter((s) => emotions.has(s)).length +
		e.lifeAreas.filter((s) => areas.has(s)).length;
	const candidates = entries.filter((e) => score(e) > 0);
	return candidates.length === 0
		? null
		: pickSeeded("read", candidates, score, u);
}

export function understoodEmotions(
	u: Pick<BindUnderstanding, "primaryEmotion" | "secondaryEmotion">
): string[] {
	return [
		...new Set(
			[
				u.primaryEmotion,
				...(u.secondaryEmotion ? [u.secondaryEmotion] : []),
			].flatMap(freeEmotionFamily)
		),
	];
}

function compareCodeUnits(a: string, b: string): number {
	if (a < b) {
		return -1;
	}
	if (a > b) {
		return 1;
	}
	return 0;
}

function pickSeeded<T extends { slug: string }>(
	actionType: string,
	candidates: readonly T[],
	score: (c: T) => number,
	u: BindUnderstanding
): { slug: string } {
	const sorted = [...candidates].sort(
		(a, b) => score(b) - score(a) || compareCodeUnits(a.slug, b.slug)
	);
	const topScore = score(sorted[0]);
	const band = sorted.filter((t) => score(t) === topScore);
	const reoffered = narrow(
		band,
		(t) => u.reofferSlugs?.includes(slugKey(actionType, t.slug)) === true
	);
	const pool = narrow(
		reoffered,
		(t) => !u.skippedSlugs?.includes(slugKey(actionType, t.slug))
	);
	const canonicalTags = [...new Set(u.thematicTags)].sort();
	const seed = [
		u.primaryEmotion,
		u.secondaryEmotion ?? "",
		...canonicalTags,
	].join("|");
	const pick = pool[hashSeed(seed) % pool.length];
	return { slug: pick.slug };
}
