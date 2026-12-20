import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { readRow } from "../../library/reads";
import { isTrackTwig, slugKey } from "./bind";
import { MAX_TWIGS } from "./prompt";
import { isTryThis } from "./tryThis";

export interface KindRecord {
	actionType: string;
	helped: number;
	ignored: number;
	skipped: number;
	tended: number;
}

export interface KindlingHistory {
	kinds: KindRecord[];
	lastOfferedSlugs: string[];
	previousTrackSlugs: string[];
	skippedSlugs: string[];
	skippedTwice: string[];
}

const WINDOW_MS = 90 * 86_400_000;
const RECENT = 10;
const MAX_POOL = 20;
const MAX_STEPS = 10;

export type ProfileId = Id<"emotional_profiles">;
type Verdict = "tended" | "skipped";

export const slugOf = (params: unknown) => {
	const slug = (params as { slug?: unknown } | null)?.slug;
	return typeof slug === "string" ? slug : undefined;
};

export const stepsOf = (ctx: QueryCtx, pathId: Id<"paths">) =>
	ctx.db
		.query("path_steps")
		.withIndex("by_path", (q) => q.eq("pathId", pathId))
		.take(MAX_STEPS);

export const kindlingsIn = (
	ctx: QueryCtx,
	profileId: ProfileId,
	from: number,
	to = Number.POSITIVE_INFINITY
) =>
	ctx.db
		.query("paths")
		.withIndex("by_emotionalProfileId_and_generatedAt", (q) =>
			q
				.eq("emotionalProfileId", profileId)
				.gte("generatedAt", from)
				.lte("generatedAt", to)
		)
		.order("desc")
		.take(RECENT);

async function historyPool(
	ctx: QueryCtx,
	profileId: ProfileId,
	matchKeys: readonly string[],
	now: number
): Promise<Doc<"paths">[]> {
	const since = now - WINDOW_MS;
	const pool = new Map<Id<"paths">, Doc<"paths">>();
	for (const key of matchKeys.slice(0, MAX_POOL - RECENT)) {
		const sessionId = ctx.db.normalizeId("sessions", key);
		if (!sessionId) {
			continue;
		}
		const paths = await ctx.db
			.query("paths")
			.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
			.take(2);
		for (const p of paths) {
			if (p.emotionalProfileId === profileId && p.generatedAt >= since) {
				pool.set(p._id, p);
			}
		}
	}
	for (const p of await kindlingsIn(ctx, profileId, since)) {
		pool.set(p._id, p);
	}
	return [...pool.values()]
		.sort((a, b) => b.generatedAt - a.generatedAt)
		.slice(0, MAX_POOL);
}

async function readHelped(
	ctx: QueryCtx,
	profileId: ProfileId,
	params: unknown
): Promise<boolean> {
	const slug = slugOf(params);
	if (slug === undefined) {
		return false;
	}
	const entry = await ctx.db
		.query("library_entries")
		.withIndex("by_slug", (q) => q.eq("slug", slug))
		.first();
	return entry
		? (await readRow(ctx, profileId, entry._id))?.helped === true
		: false;
}

export async function loadHistory(
	ctx: QueryCtx,
	profileId: ProfileId,
	matchKeys: readonly string[],
	now: number,
	sessionId?: Id<"sessions">
): Promise<KindlingHistory> {
	const records = new Map<string, KindRecord>();
	const verdicts = new Map<string, Verdict[]>();
	const readSlugs = new Set<string | undefined>();
	const slugVerdicts = new Map<string, Verdict>();
	const pool = await historyPool(ctx, profileId, matchKeys, now);
	const previousKindling = pool.find((p) => p.sessionId !== sessionId);
	const lastOffered = new Map<string, string>();
	const previousTrackSlugs: string[] = [];
	for (const path of pool) {
		for (const step of await stepsOf(ctx, path._id)) {
			const type = step.actionType;
			const stepSlug = slugOf(step.params);
			if (
				stepSlug !== undefined &&
				isTrackTwig(type) &&
				path.sessionId !== sessionId
			) {
				if (!lastOffered.has(type)) {
					lastOffered.set(type, stepSlug);
				}
				if (path._id === previousKindling?._id) {
					previousTrackSlugs.push(stepSlug);
				}
			}
			if (step.state === "pending" && path.status === "active") {
				continue;
			}
			const r = records.get(type) ?? {
				actionType: type,
				helped: 0,
				ignored: 0,
				skipped: 0,
				tended: 0,
			};
			records.set(type, r);
			if (step.state === "pending") {
				r.ignored += 1;
				continue;
			}
			const verdict: Verdict = step.state === "done" ? "tended" : "skipped";
			const key = stepSlug === undefined ? undefined : slugKey(type, stepSlug);
			if (key !== undefined && !slugVerdicts.has(key)) {
				slugVerdicts.set(key, verdict);
			}
			if (verdict === "skipped") {
				r.skipped += 1;
			} else {
				r.tended += 1;
				if (type === "read" && !readSlugs.has(stepSlug)) {
					readSlugs.add(stepSlug);
					if (await readHelped(ctx, profileId, step.params)) {
						r.helped += 1;
					}
				}
			}
			verdicts.set(type, [...(verdicts.get(type) ?? []), verdict]);
		}
	}
	return {
		kinds: [...records.values()]
			.filter((r) => r.tended + r.skipped > 0)
			.sort((a, b) => (a.actionType < b.actionType ? -1 : 1)),
		lastOfferedSlugs: [...lastOffered]
			.map(([type, slug]) => slugKey(type, slug))
			.sort(),
		previousTrackSlugs: previousTrackSlugs.sort(),
		skippedSlugs: [...slugVerdicts]
			.filter(([, v]) => v === "skipped")
			.map(([slug]) => slug)
			.sort(),
		skippedTwice: [...verdicts]
			.filter(([, v]) => v[0] === "skipped" && v[1] === "skipped")
			.map(([type]) => type)
			.sort(),
	};
}

export function withhold<T extends { actionType: string }>(
	catalog: readonly T[],
	skippedTwice: readonly string[]
): { catalog: T[]; withheld: string[] } {
	const withheld: string[] = [];
	const slots = (without: string[]) =>
		new Set(
			catalog
				.filter((c) => !without.includes(c.actionType))
				.map((c) => (isTryThis(c.actionType) ? "try" : c.actionType))
		).size;
	for (const type of skippedTwice) {
		if (!catalog.some((c) => c.actionType === type)) {
			continue;
		}
		if (slots([...withheld, type]) >= MAX_TWIGS) {
			withheld.push(type);
		}
	}
	return {
		catalog: catalog.filter((c) => !withheld.includes(c.actionType)),
		withheld,
	};
}
