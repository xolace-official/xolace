import { describe, expect, it } from "vitest";
import {
	REFLECTION_CONSOLIDATION_MODEL,
	REFLECTION_LIGHT_MODEL,
} from "../ai/providers/anthropic";
import { costNanos, EMBEDDING_MODEL } from "./costPrices";

/**
 * Prices are integer nanodollars per token ($1 per million tokens = 1,000).
 * Expected values are worked by hand from the published per-million prices.
 */
describe("memory call prices", () => {
	it("prices Sonnet 5.5 input and output", () => {
		// 1,000 × $2/M + 200 × $10/M = $0.004
		expect(
			costNanos("claude-sonnet-5-5", { inputTokens: 1000, outputTokens: 200 })
		).toBe(4_000_000);
	});

	it("prices Haiku 5.5, cache reads and writes included", () => {
		// 1,000 × $0.10 + 100 × $0.50 + 2,000 written × $0.125 + 4,000 read × $0.01, per M
		expect(
			costNanos("claude-haiku-5-5", {
				cacheReadTokens: 4000,
				cacheWriteTokens: 2000,
				inputTokens: 1000,
				outputTokens: 100,
			})
		).toBe(100_000 + 50_000 + 250_000 + 40_000);
	});

	it("prices a Haiku 5.5 prompt over 100K tokens at the long-context rate", () => {
		// 150,000 × $0.50/M + 1,000 × $2.50/M
		expect(
			costNanos("claude-haiku-5-5", {
				inputTokens: 150_000,
				outputTokens: 1000,
			})
		).toBe(77_500_000);
	});

	it("prices embeddings by input tokens", () => {
		// 500 × $0.02/M
		expect(costNanos(EMBEDDING_MODEL, { inputTokens: 500 })).toBe(10_000);
	});

	it("leaves a model missing from the table unpriced", () => {
		expect(costNanos("gpt-imaginary", { inputTokens: 500 })).toBeNull();
	});

	it("prices every model a memory call uses today", () => {
		for (const model of [
			REFLECTION_LIGHT_MODEL,
			REFLECTION_CONSOLIDATION_MODEL,
			EMBEDDING_MODEL,
		]) {
			expect(costNanos(model, { inputTokens: 1 })).toBeGreaterThan(0);
		}
	});
});
