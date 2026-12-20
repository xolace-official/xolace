import type Anthropic from "@anthropic-ai/sdk";
import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	type ActionCtx,
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { utcMonth } from "../credits/usage";
import { getTier, type PremiumTier } from "../lib/premium";
import {
	costNanos,
	EMBEDDING_MODEL,
	type MemoryCostFeature,
	memoryCostFeatureValidator,
	tokenUsageValidator,
} from "./costPrices";

export const REQUEST_LOG_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH_SIZE = 200;
const TOTAL_SHARDS = 8;
const MAX_ACTION_MS = 10 * 60 * 1000;

const memoryCostEventValidator = v.object({
	eventKey: v.string(),
	feature: memoryCostFeatureValidator,
	model: v.string(),
	profileId: v.id("emotional_profiles"),
	startedAt: v.optional(v.number()),
	usage: tokenUsageValidator,
});

export type MemoryCostEvent = Infer<typeof memoryCostEventValidator>;

function shardOf(profileId: Id<"emotional_profiles">): number {
	let hash = 0;
	for (const char of profileId) {
		hash = (hash + (char.codePointAt(0) ?? 0)) % TOTAL_SHARDS;
	}
	return hash;
}

interface Counts {
	calls: number;
	costNanos: number;
	inputTokens: number;
	outputTokens: number;
}

const NO_COUNTS: Counts = {
	calls: 0,
	costNanos: 0,
	inputTokens: 0,
	outputTokens: 0,
};

const sumCounts = (row: Counts | null, counts: Counts): Counts => ({
	calls: (row?.calls ?? 0) + counts.calls,
	costNanos: (row?.costNanos ?? 0) + counts.costNanos,
	inputTokens: (row?.inputTokens ?? 0) + counts.inputTokens,
	outputTokens: (row?.outputTokens ?? 0) + counts.outputTokens,
});

export const record = internalMutation({
	args: memoryCostEventValidator,
	handler: async (ctx, args) => {
		const seen = await ctx.db
			.query("memory_cost_events")
			.withIndex("by_eventKey", (q) => q.eq("eventKey", args.eventKey))
			.first();
		if (seen) {
			return null;
		}
		const profile = await ctx.db.get("emotional_profiles", args.profileId);
		if (!profile) {
			return null;
		}
		const { tier } = await getTier(ctx, profile);
		const cost = costNanos(args.model, args.usage);
		if (cost === null) {
			console.error("[memoryCost] no price for model", args.model);
		}
		const now = Date.now();
		const cacheReadTokens = args.usage.cacheReadTokens ?? 0;
		const cacheWriteTokens = args.usage.cacheWriteTokens ?? 0;
		const outputTokens = args.usage.outputTokens ?? 0;
		const key = {
			feature: args.feature,
			model: args.model,
			month: utcMonth(now),
			tier,
		};
		const counts = {
			calls: 1,
			costNanos: cost ?? 0,
			inputTokens: args.usage.inputTokens + cacheReadTokens + cacheWriteTokens,
			outputTokens,
		};
		const startedAt = args.startedAt ?? now - MAX_ACTION_MS;
		const erased =
			profile.dataWipeInProgress === true ||
			(profile.erasedAt !== undefined && startedAt <= profile.erasedAt);
		if (erased) {
			await addToTotals(ctx, args.profileId, key, counts);
			return null;
		}
		await ctx.db.insert("memory_cost_events", {
			cacheReadTokens,
			cacheWriteTokens,
			costNanos: cost,
			createdAt: now,
			emotionalProfileId: args.profileId,
			eventKey: args.eventKey,
			feature: args.feature,
			inputTokens: args.usage.inputTokens,
			model: args.model,
			outputTokens,
			tier,
		});
		await addToRollups(ctx, args.profileId, key, counts);
		return null;
	},
	returns: v.null(),
});

interface RollupKey {
	feature: MemoryCostFeature;
	model: string;
	month: string;
	tier: PremiumTier;
}

async function addToRollups(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	key: RollupKey,
	counts: Counts
): Promise<void> {
	const userMonth = await ctx.db
		.query("memory_cost_months")
		.withIndex(
			"by_emotionalProfileId_and_month_and_tier_and_feature_and_model",
			(q) =>
				q
					.eq("emotionalProfileId", profileId)
					.eq("month", key.month)
					.eq("tier", key.tier)
					.eq("feature", key.feature)
					.eq("model", key.model)
		)
		.unique();
	if (userMonth) {
		await ctx.db.patch(
			"memory_cost_months",
			userMonth._id,
			sumCounts(userMonth, counts)
		);
	} else {
		await ctx.db.insert("memory_cost_months", {
			...key,
			...counts,
			emotionalProfileId: profileId,
		});
	}
	await addToTotals(ctx, profileId, key, counts);
}

async function addToTotals(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	key: RollupKey,
	counts: Counts
): Promise<void> {
	const shard = shardOf(profileId);
	const everyoneMonth = await ctx.db
		.query("memory_cost_totals")
		.withIndex("by_month_and_tier_and_feature_and_model_and_shard", (q) =>
			q
				.eq("month", key.month)
				.eq("tier", key.tier)
				.eq("feature", key.feature)
				.eq("model", key.model)
				.eq("shard", shard)
		)
		.unique();
	if (everyoneMonth) {
		await ctx.db.patch(
			"memory_cost_totals",
			everyoneMonth._id,
			sumCounts(everyoneMonth, counts)
		);
	} else {
		await ctx.db.insert("memory_cost_totals", { ...key, ...counts, shard });
	}
}

export async function recordMemoryCost(
	ctx: ActionCtx,
	event: MemoryCostEvent
): Promise<void> {
	const { usage } = event;
	const tokens =
		usage.inputTokens +
		(usage.outputTokens ?? 0) +
		(usage.cacheReadTokens ?? 0) +
		(usage.cacheWriteTokens ?? 0);
	if (tokens === 0) {
		return;
	}
	try {
		await ctx.runMutation(internal.memory.costLedger.record, event);
	} catch (error) {
		console.error("[memoryCost] not recorded", error);
	}
}

export async function recordEmbedding(
	ctx: ActionCtx,
	event: {
		eventKey: string;
		feature: MemoryCostFeature;
		profileId: Id<"emotional_profiles">;
		startedAt?: number;
		tokens: number;
	}
): Promise<void> {
	await recordMemoryCost(ctx, {
		eventKey: event.eventKey,
		feature: event.feature,
		model: EMBEDDING_MODEL,
		profileId: event.profileId,
		startedAt: event.startedAt,
		usage: { inputTokens: event.tokens },
	});
}

export async function recordAnthropicCall(
	ctx: ActionCtx,
	call: {
		feature: MemoryCostFeature;
		model: string;
		profileId: Id<"emotional_profiles">;
		response: Pick<Anthropic.Message, "id" | "usage">;
		startedAt?: number;
	}
): Promise<void> {
	const { id, usage } = call.response;
	if (!(id && usage)) {
		console.error("[memoryCost] response without id or usage");
		return;
	}
	await recordMemoryCost(ctx, {
		eventKey: id,
		feature: call.feature,
		model: call.model,
		profileId: call.profileId,
		startedAt: call.startedAt,
		usage: {
			cacheReadTokens: usage.cache_read_input_tokens ?? 0,
			cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
			inputTokens: usage.input_tokens,
			outputTokens: usage.output_tokens,
		},
	});
}

export const sweepRequestLog = internalMutation({
	args: {},
	handler: async (ctx) => {
		const cutoff = Date.now() - REQUEST_LOG_DAYS * DAY_MS;
		const old = await ctx.db
			.query("memory_cost_events")
			.withIndex("by_createdAt", (q) => q.lt("createdAt", cutoff))
			.take(BATCH_SIZE);
		for (const row of old) {
			await ctx.db.delete("memory_cost_events", row._id);
		}
		if (old.length === BATCH_SIZE) {
			await ctx.scheduler.runAfter(
				0,
				internal.memory.costLedger.sweepRequestLog,
				{}
			);
		}
		return null;
	},
	returns: v.null(),
});

export async function drainMemoryCost(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const events = await ctx.db
		.query("memory_cost_events")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(BATCH_SIZE);
	for (const row of events) {
		await ctx.db.delete("memory_cost_events", row._id);
	}
	const months = await ctx.db
		.query("memory_cost_months")
		.withIndex(
			"by_emotionalProfileId_and_month_and_tier_and_feature_and_model",
			(q) => q.eq("emotionalProfileId", profileId)
		)
		.take(BATCH_SIZE);
	for (const row of months) {
		await ctx.db.delete("memory_cost_months", row._id);
	}
	return events.length === BATCH_SIZE || months.length === BATCH_SIZE;
}

export type MemoryCostRow = Counts & {
	feature: MemoryCostFeature;
	model: string;
	tier: PremiumTier;
};

const byKey = (a: MemoryCostRow, b: MemoryCostRow) =>
	a.tier.localeCompare(b.tier) ||
	a.feature.localeCompare(b.feature) ||
	a.model.localeCompare(b.model);

const ROWS_PER_MONTH = 64;

export async function memoryCostFor(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	months: string[]
): Promise<(Counts & { month: string; rows: MemoryCostRow[] })[]> {
	const oldest = months.at(-1);
	if (oldest === undefined) {
		return [];
	}
	const rows = await ctx.db
		.query("memory_cost_months")
		.withIndex(
			"by_emotionalProfileId_and_month_and_tier_and_feature_and_model",
			(q) => q.eq("emotionalProfileId", profileId).gte("month", oldest)
		)
		.take(months.length * ROWS_PER_MONTH);
	return months.flatMap((month) => {
		const inMonth = rows
			.filter((r) => r.month === month)
			.map(
				(r): MemoryCostRow => ({
					calls: r.calls,
					costNanos: r.costNanos,
					feature: r.feature,
					inputTokens: r.inputTokens,
					model: r.model,
					outputTokens: r.outputTokens,
					tier: r.tier,
				})
			)
			.sort(byKey);
		if (inMonth.length === 0) {
			return [];
		}
		const sum = inMonth.reduce<Counts>(
			(acc, r) => sumCounts(acc, r),
			NO_COUNTS
		);
		return [{ ...sum, month, rows: inMonth }];
	});
}

export async function memoryCostTotals(
	ctx: QueryCtx,
	months: string[]
): Promise<(MemoryCostRow & { month: string })[]> {
	const oldest = months.at(-1);
	if (oldest === undefined) {
		return [];
	}
	const shards = await ctx.db
		.query("memory_cost_totals")
		.withIndex("by_month_and_tier_and_feature_and_model_and_shard", (q) =>
			q.gte("month", oldest)
		)
		.take(months.length * ROWS_PER_MONTH * TOTAL_SHARDS);
	const totals = new Map<string, MemoryCostRow & { month: string }>();
	for (const shard of shards) {
		const rowKey = `${shard.month}|${shard.tier}|${shard.feature}|${shard.model}`;
		const sum = sumCounts(totals.get(rowKey) ?? null, shard);
		totals.set(rowKey, {
			...sum,
			feature: shard.feature,
			model: shard.model,
			month: shard.month,
			tier: shard.tier,
		});
	}
	return months.flatMap((month) =>
		[...totals.values()].filter((t) => t.month === month).sort(byKey)
	);
}
