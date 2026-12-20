import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
} from "../_generated/server";
import {
	MEMORY_PROFILE_MODEL,
	requestMemoryProfile,
} from "../ai/memoryProfile";
import {
	buildProfilePrompt,
	type ParsedLine,
	parseProfileReply,
} from "../ai/prompts/memoryProfile";
import { extractTextFromResponse } from "../ai/providers/anthropic";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { recordAnthropicCall } from "./costLedger";
import {
	fallbackCut,
	memoryAccess,
	memorySetting,
	memoryUnchanged,
	type RememberedItem,
	readsMemoryProfile,
	rememberedItems,
} from "./gate";
import { beingErased } from "./items";
import { memoryItemTypeValidator } from "./itemValidators";
import { memoryPool } from "./pools";
import {
	estimateTokens,
	mayCite,
	PROFILE_TOKEN_CAP,
	renderMemoryProfile,
} from "./profileRender";
import { memoryProfileRow, queueProfileBuild } from "./profileStore";
import {
	BUCKET_ENTRIES,
	isBucket,
	LATELY_LINES,
	LATELY_MS,
	type ProfileLine,
	type ProfileSection,
	profileSectionValidator,
	TALK_LINES,
	UNSEEN_MS,
} from "./profileValidators";

const CLAIM_BATCH = 50;

const PROFILE_ITEMS = 80;

const MEMORY_PROFILE_VERSION = `memory-profile-v1-${MEMORY_PROFILE_MODEL}`;

export const queueBuild = internalMutation({
	args: { profileId: v.id("emotional_profiles") },
	handler: async (ctx, { profileId }) => {
		await queueProfileBuild(ctx, profileId);
		return null;
	},
	returns: v.null(),
});

export const hasMemoryProfile = internalQuery({
	args: { profileId: v.id("emotional_profiles") },
	handler: async (ctx, { profileId }) =>
		await readsMemoryProfile(
			ctx,
			profileId,
			(await memorySetting(ctx, profileId)).since
		),
	returns: v.boolean(),
});

export const claimBuilds = internalMutation({
	args: {},
	handler: async (ctx) => {
		const rows = await ctx.db
			.query("memory_profile_queue")
			.withIndex("by_queuedAt")
			.take(CLAIM_BATCH);
		for (const row of rows) {
			await ctx.db.delete("memory_profile_queue", row._id);
			await memoryPool.enqueueAction(ctx, internal.memory.profile.build, {
				...(row.backfill ? { backfill: true } : {}),
				profileId: row.emotionalProfileId,
			});
		}
		if (rows.length === CLAIM_BATCH) {
			await ctx.scheduler.runAfter(0, internal.memory.profile.claimBuilds, {});
		}
		return null;
	},
	returns: v.null(),
});

const stillHolds = (item: RememberedItem, now: number) =>
	mayCite(item) && item.lastSeenAt >= now - UNSEEN_MS;

const evidenceValidator = v.object({
	id: v.id("memory_items"),
	lastSeenAt: v.number(),
	sightings: v.number(),
	text: v.string(),
	told: v.boolean(),
	type: memoryItemTypeValidator,
});

export const buildInput = internalQuery({
	args: {
		// When the caller read the clock: a query can't (lib/queryClock.ts).
		now: queryNowArg,
		profileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { profileId, ...args }) => {
		const access = await memoryAccess(ctx, profileId, "memoryProfileWriter");
		if (!access.personalMemory) {
			return null;
		}
		const now = clientNow(args.now);
		const items = (
			await rememberedItems(ctx, access, now, undefined, {
				skipKitTools: true,
			})
		)
			.filter((i) => stillHolds(i, now))
			.slice(0, PROFILE_ITEMS);
		const shown = new Set<string>(items.map((i) => i.id));
		const row = await memoryProfileRow(ctx, profileId);
		return {
			current: (row?.lines ?? [])
				.filter((l) => l.itemIds.every((id) => shown.has(id)))
				.map((l) => ({
					itemIds: l.itemIds,
					section: l.section,
					summary: l.summary === true,
					text: l.text,
				})),
			fallbackCut: await fallbackCut(ctx, profileId),
			generation: access.generation,
			hasProfile: row !== null,
			items: items.map((i) => ({
				id: i.id,
				lastSeenAt: i.lastSeenAt,
				sightings: i.sightings,
				text: i.text,
				told: i.told,
				type: i.type,
			})),
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			current: v.array(
				v.object({
					itemIds: v.array(v.id("memory_items")),
					section: profileSectionValidator,
					summary: v.boolean(),
					text: v.string(),
				})
			),
			fallbackCut: v.boolean(),
			generation: v.number(),
			hasProfile: v.boolean(),
			items: v.array(evidenceValidator),
		})
	),
});

const isoDay = (at: number) => new Date(at).toISOString().slice(0, 10);

export const build = internalAction({
	args: {
		backfill: v.optional(v.boolean()),
		profileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { backfill, profileId }) => {
		const readAt = Date.now();
		const input = await ctx.runQuery(internal.memory.profile.buildInput, {
			now: readAt,
			profileId,
		});
		if (
			!input ||
			(input.items.length === 0 && !input.hasProfile && !input.fallbackCut)
		) {
			return null;
		}
		let lines: ParsedLine[] = [];
		const refs = input.items.map((_, i) => `i${i + 1}`);
		if (input.items.length > 0) {
			const refOf = new Map<string, string>(
				input.items.map((item, i) => [item.id, refs[i] ?? ""])
			);
			const startedAt = Date.now();
			const response = await requestMemoryProfile(
				buildProfilePrompt({
					current: input.current.map((l) => ({
						cites: l.itemIds.map((id) => refOf.get(id) ?? ""),
						section: l.section,
						summary: l.summary,
						text: l.text,
					})),
					items: input.items.map((item, i) => ({
						lastSeen: isoDay(item.lastSeenAt),
						ref: refs[i] ?? "",
						sightings: item.sightings,
						text: item.text,
						told: item.told,
						type: item.type,
					})),
					today: isoDay(startedAt),
				})
			);
			await recordAnthropicCall(ctx, {
				feature: backfill ? "backfill" : "memory_profile_lines",
				model: MEMORY_PROFILE_MODEL,
				profileId,
				response,
				startedAt,
			});
			const parsed = parseProfileReply(extractTextFromResponse(response), refs);
			if (parsed === null) {
				console.warn("[memoryProfile] unreadable reply, profile kept", {
					profileId,
				});
				return null;
			}
			lines = parsed;
		}
		const idOf = new Map(input.items.map((item, i) => [refs[i], item.id]));
		await ctx.runMutation(internal.memory.profile.save, {
			generation: input.generation,
			lines: lines.map((l) => ({
				itemIds: l.cites.flatMap((ref) => idOf.get(ref) ?? []),
				section: l.section,
				summary: l.summary,
				text: l.text,
			})),
			profileId,
			readAt,
		});
		return null;
	},
	returns: v.null(),
});

type Drafted = Omit<ProfileLine, "at"> & { at: number };

function boundSections(lines: Drafted[], now: number): Drafted[] {
	const kept: Drafted[] = [];
	const sections = new Set(lines.map((l) => l.section));
	for (const section of sections) {
		const all = lines
			.filter((l) => l.section === section)
			.sort((a, b) => b.at - a.at);
		if (isBucket(section)) {
			const summary = all.find((l) => l.summary);
			const others = all.filter((l) => !l.summary);
			kept.push(
				...(summary ? [summary] : []),
				...others.slice(0, BUCKET_ENTRIES - (summary ? 1 : 0))
			);
		} else if (section === "lately") {
			kept.push(
				...all.filter((l) => l.at >= now - LATELY_MS).slice(0, LATELY_LINES)
			);
		} else {
			kept.push(...all.slice(0, TALK_LINES));
		}
	}
	return kept;
}

const worstCost = (lines: Drafted[], calibration: string | undefined) =>
	estimateTokens(
		renderMemoryProfile(
			{ calibration, lines: lines.map((l) => ({ ...l, told: false })) },
			Number.POSITIVE_INFINITY
		) ?? ""
	);

function underCap(lines: Drafted[], calibration: string | undefined) {
	const kept = [...lines];
	while (kept.length > 0 && worstCost(kept, calibration) > PROFILE_TOKEN_CAP) {
		const count = (s: ProfileSection) =>
			kept.filter((l) => l.section === s).length;
		const fullest = kept.reduce((a, b) =>
			count(b.section) > count(a.section) ? b : a
		).section;
		const candidates = kept.filter((l) => l.section === fullest);
		const pool = candidates.some((l) => !l.summary)
			? candidates.filter((l) => !l.summary)
			: candidates;
		const oldest = pool.reduce((a, b) => (b.at < a.at ? b : a));
		kept.splice(kept.indexOf(oldest), 1);
	}
	return kept;
}

export const save = internalMutation({
	args: {
		generation: v.number(),
		lines: v.array(
			v.object({
				itemIds: v.array(v.id("memory_items")),
				section: profileSectionValidator,
				summary: v.boolean(),
				text: v.string(),
			})
		),
		profileId: v.id("emotional_profiles"),
		readAt: v.number(),
	},
	handler: async (ctx, { generation, lines, profileId, readAt }) => {
		if (
			!(await memoryUnchanged(ctx, profileId, generation)) ||
			(await beingErased(ctx, profileId, readAt))
		) {
			return null;
		}
		const now = Date.now();
		const access = await memoryAccess(ctx, profileId, "memoryProfileWriter");
		const evidence = new Map(
			(
				await rememberedItems(ctx, access, now, undefined, {
					skipKitTools: true,
				})
			)
				.filter((i) => stillHolds(i, now))
				.map((i) => [i.id as Id<"memory_items">, i])
		);
		const drafted: Drafted[] = lines.flatMap((line) => {
			const items = line.itemIds.map((id) => evidence.get(id));
			if (items.length === 0 || items.some((i) => i === undefined)) {
				return [];
			}
			return [
				{
					at: Math.max(...items.map((i) => i?.lastSeenAt ?? 0)),
					itemIds: [...new Set(line.itemIds)],
					section: line.section,
					text: line.text,
					...(line.summary ? { summary: true } : {}),
				},
			];
		});
		const row = await memoryProfileRow(ctx, profileId);
		if (row?.readAt !== undefined && row.readAt > readAt) {
			return null;
		}
		const cut = await fallbackCut(ctx, profileId);
		if (!(row || drafted.length > 0 || cut)) {
			return null;
		}
		const calibration = row
			? row.calibration
			: await carriedCalibration(access.since);
		const kept = underCap(boundSections(drafted, now), calibration);
		if (row) {
			await ctx.db.patch("memory_profiles", row._id, {
				lines: kept,
				readAt,
				...(cut ? { semanticCut: true } : {}),
				updatedAt: now,
				version: row.version + 1,
				writerVersion: MEMORY_PROFILE_VERSION,
			});
		} else {
			await ctx.db.insert("memory_profiles", {
				...(calibration ? { calibration } : {}),
				emotionalProfileId: profileId,
				lines: kept,
				readAt,
				...(cut ? { semanticCut: true } : {}),
				updatedAt: now,
				version: 1,
				writerVersion: MEMORY_PROFILE_VERSION,
			});
		}
		return null;

		async function carriedCalibration(
			since: number
		): Promise<string | undefined> {
			const profile = await ctx.db.get("emotional_profiles", profileId);
			const semantic = profile?.currentSemanticProfileId
				? await ctx.db.get(
						"semantic_profiles",
						profile.currentSemanticProfileId
					)
				: null;
			return semantic && semantic.createdAt >= since
				? semantic.calibration
				: undefined;
		}
	},
	returns: v.null(),
});
