import { type Infer, v } from "convex/values";

export const memoryCostFeatureValidator = v.union(
	v.literal("episode"),
	v.literal("recall"),
	v.literal("memory_profile"),
	v.literal("memory_items"),
	v.literal("memory_corrections"),
	v.literal("memory_profile_lines"),
	v.literal("backfill"),
	v.literal("follow_up_anchor"),
	v.literal("follow_up_fit"),
	/** Kit tools' tool-lane embeds (#1250): not personal memory, kept with it off. */
	v.literal("kit_tools"),
	/** Drafting a support kit from their own tools (#1238), `ai/kits.ts`. */
	v.literal("kit_draft"),
	/** Reading a kit's final wording before its link goes out (#1240), `ai/kitWording.ts`. */
	v.literal("kit_wording")
);
export type MemoryCostFeature = Infer<typeof memoryCostFeatureValidator>;

export const EMBEDDING_MODEL = "text-embedding-3-small";

export const tokenUsageValidator = v.object({
	cacheReadTokens: v.optional(v.number()),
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
	longContext?: { above: number; rates: Rates };
};

const NANOS_PER_DOLLAR_PER_MILLION = 1000;
const perMillion = (dollars: number) =>
	Math.round(dollars * NANOS_PER_DOLLAR_PER_MILLION);

/** A 5-minute prompt cache write costs this many times an input token. */
const CACHE_WRITE_PER_INPUT = 1.25;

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
	"claude-haiku-5-5": {
		...anthropic(0.1, 0.5, 0.01),
		longContext: {
			above: HAIKU_LONG_CONTEXT_ABOVE,
			rates: anthropic(0.5, 2.5, 0.05),
		},
	},
	"claude-sonnet-5-5": anthropic(2, 10, 0.1),
	[EMBEDDING_MODEL]: { cacheRead: 0, cacheWrite: 0, input: 20, output: 0 },
};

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
