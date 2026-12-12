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
 * - `recall`: embedding a reader's query to search episodes;
 * - `memory_profile`: the memory profile writer (light pass and
 *   consolidation, the insights it writes and its own recall).
 * Later memory tickets add theirs (memory items, backfill) here.
 */
export const memoryCostFeatureValidator = v.union(
	v.literal("episode"),
	v.literal("recall"),
	v.literal("memory_profile")
);
export type MemoryCostFeature = Infer<typeof memoryCostFeatureValidator>;

/** The episode embedding model; `rag.ts` builds its embedder from this id. */
export const EMBEDDING_MODEL = "text-embedding-3-small";

/** Token counts for one call, as the provider reported them. */
export type TokenUsage = {
	inputTokens: number;
	outputTokens?: number;
	/** Input tokens read from the prompt cache. */
	cacheReadTokens?: number;
	/** Input tokens written to the prompt cache. */
	cacheWriteTokens?: number;
};

type Rates = {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
};

type ModelPrice = Rates & {
	/** A prompt (input and cache tokens) over `above` tokens is priced at `rates`. */
	longContext?: { above: number; rates: Rates };
};

/** $ per million tokens → nanodollars per token. */
const NANOS_PER_DOLLAR_PER_MILLION = 1000;
const perMillion = (dollars: number) =>
	Math.round(dollars * NANOS_PER_DOLLAR_PER_MILLION);

/** Anthropic's rates: cache writes 1.25× input, `cacheRead` as published. */
const anthropic = (
	input: number,
	output: number,
	cacheRead: number
): Rates => ({
	cacheRead: perMillion(cacheRead),
	cacheWrite: perMillion(input * 1.25),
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
