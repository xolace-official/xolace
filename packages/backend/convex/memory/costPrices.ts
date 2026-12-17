import { type Infer, v } from "convex/values";

// =============================================================
// MEMORY COST PRICES (#1076): what each model a memory call uses costs, in
// integer nanodollars per token ($1 per million tokens = 1,000), so a cost
// adds up exactly and never drifts through floating point. Keyed by the
// model id the call sends. Pure: no runtime imports.
//
// Sources: Anthropic's and OpenAI's list prices, first-party API. A cache
// write is the 5-minute one (1.25× input); no memory call caches today.
// Change a price here when the provider does: rows already recorded keep
// the cost they were recorded at.
// =============================================================

/**
 * What a memory call was for, so the cost review can weigh each lever:
 * - `episode`: embedding a session or a daily-quote reply as an episode;
 * - `recall`: embedding a reader's text query to search episodes. The
 *   mirror and clarify recall with the session's vector instead, which
 *   exercise search shares and which is spent with memory off too, so it is
 *   not counted here: today only the memory eval records `recall`;
 * - `memory_profile`: the memory profile writer (light pass and
 *   consolidation, its own recall). Consolidation writes insights in the
 *   same calls, so their cost is here too; insights are Plus-only, so the
 *   free tier's row is the memory profile alone.
 * - `memory_items`: memory item extraction (#1078), its model call and the
 *   embedding of each item it keeps. A Talk's corrections (#1082) ride on that
 *   same call once the talk ends, so they cost nothing more.
 * - `memory_corrections`: reading a vent for corrections of the user's memory
 *   items (#1082), one quick call beside its classifier when there are items
 *   to correct. Tiered: every such vent for Xolace Plus; for a free user only
 *   those that sound like a correction (`CORRECTION_CUES`), so most free vents
 *   make no call. A Talk makes none. Embedding a corrected item is
 *   `memory_items`.
 * - `memory_profile_lines`: building the memory profile from memory items
 *   (#1083), one quick call per user per batch of changes to their items,
 *   off the critical path.
 * - `backfill`: the memory backfill (#1086), every call it makes for the
 *   sessions it reads: their extraction, the embedding of each item kept and
 *   of each episode re-made, and the memory profile build it queues.
 * - `follow_up_anchor`: a follow-up's anchor question (#1104), one quick
 *   call per follow-up whose session told memory a tool that helped, once
 *   extraction has read it, off the critical path.
 * - `follow_up_fit`: ranking a follow-up's next step tools (#1108), one
 *   embedding of the anchor question and mirror per follow-up shown, once,
 *   only for a user with a told tool.
 */
export const memoryCostFeatureValidator = v.union(
	v.literal("episode"),
	v.literal("recall"),
	v.literal("memory_profile"),
	v.literal("memory_items"),
	v.literal("memory_corrections"),
	v.literal("memory_profile_lines"),
	v.literal("backfill"),
	v.literal("follow_up_anchor"),
	v.literal("follow_up_fit")
);
export type MemoryCostFeature = Infer<typeof memoryCostFeatureValidator>;

/** The episode embedding model; `rag.ts` builds its embedder from this id. */
export const EMBEDDING_MODEL = "text-embedding-3-small";

/** Token counts for one call, as the provider reported them. */
export const tokenUsageValidator = v.object({
	/** Input tokens read from the prompt cache. */
	cacheReadTokens: v.optional(v.number()),
	/** Input tokens written to the prompt cache. */
	cacheWriteTokens: v.optional(v.number()),
	inputTokens: v.number(),
	outputTokens: v.optional(v.number()),
});
export type TokenUsage = Infer<typeof tokenUsageValidator>;

interface Rates {
	cacheRead: number;
	cacheWrite: number;
	input: number;
	output: number;
}

type ModelPrice = Rates & {
	/** A prompt (input and cache tokens) over `above` tokens is priced at `rates`. */
	longContext?: { above: number; rates: Rates };
};

/** $ per million tokens → nanodollars per token. */
const NANOS_PER_DOLLAR_PER_MILLION = 1000;
const perMillion = (dollars: number) =>
	Math.round(dollars * NANOS_PER_DOLLAR_PER_MILLION);

/** A 5-minute prompt cache write costs this many times an input token. */
const CACHE_WRITE_PER_INPUT = 1.25;

/** Anthropic's rates: cache writes at `CACHE_WRITE_PER_INPUT`, reads as published. */
const anthropic = (
	input: number,
	output: number,
	cacheRead: number
): Rates => ({
	cacheRead: perMillion(cacheRead),
	cacheWrite: perMillion(input * CACHE_WRITE_PER_INPUT),
	input: perMillion(input),
	output: perMillion(output),
});

const HAIKU_LONG_CONTEXT_ABOVE = 100_000;

const MODEL_PRICES: Record<string, ModelPrice> = {
	// Haiku 5.5: $0.10 / $0.50, cache reads $0.01; a prompt over 100K tokens
	// $0.50 / $2.50.
	"claude-haiku-5-5": {
		...anthropic(0.1, 0.5, 0.01),
		longContext: {
			above: HAIKU_LONG_CONTEXT_ABOVE,
			rates: anthropic(0.5, 2.5, 0.05),
		},
	},
	// Sonnet 5.5: $2 / $10, cache reads $0.10.
	"claude-sonnet-5-5": anthropic(2, 10, 0.1),
	// OpenAI text-embedding-3-small: $0.02 per million input tokens.
	[EMBEDDING_MODEL]: { cacheRead: 0, cacheWrite: 0, input: 20, output: 0 },
};

/**
 * What one call to `model` cost, in nanodollars, or null when the model is
 * not in the table (the ledger still counts its tokens).
 */
export function costNanos(model: string, usage: TokenUsage): number | null {
	const price = MODEL_PRICES[model];
	if (!price) {
		return null;
	}
	const cacheRead = usage.cacheReadTokens ?? 0;
	const cacheWrite = usage.cacheWriteTokens ?? 0;
	const prompt = usage.inputTokens + cacheRead + cacheWrite;
	const rates =
		price.longContext && prompt > price.longContext.above
			? price.longContext.rates
			: price;
	return (
		usage.inputTokens * rates.input +
		(usage.outputTokens ?? 0) * rates.output +
		cacheRead * rates.cacheRead +
		cacheWrite * rates.cacheWrite
	);
}
