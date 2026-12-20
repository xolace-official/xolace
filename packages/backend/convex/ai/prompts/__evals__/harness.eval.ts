import { describe, expect, it } from "vitest";

export const hasApiKey = (): boolean => !!process.env.ANTHROPIC_API_KEY;

export interface LabeledCase<E> {
	anchor?: boolean;
	expected: E;
	note: string;
}

export interface EvalOptions {
	threshold?: number;
	timeoutMs?: number;
}

/** A live model call does not fit vitest's 5s default. */
const DEFAULT_CASE_TIMEOUT_MS = 30_000;

export function runLabeledEval<E, C extends LabeledCase<E>>(
	suiteName: string,
	cases: C[],
	run: (c: C) => Promise<E>,
	options: EvalOptions = {}
): void {
	const threshold = options.threshold ?? 0.8;
	const timeoutMs = options.timeoutMs ?? DEFAULT_CASE_TIMEOUT_MS;

	describe(suiteName, () => {
		let correct = 0;
		const missed: string[] = [];

		for (const c of cases) {
			const label = `${c.anchor ? "[anchor] " : ""}${c.note}`;
			it.skipIf(!hasApiKey())(
				label,
				async () => {
					const got = await run(c);
					if (got === c.expected) {
						correct += 1;
					} else {
						missed.push(`${label}: ${String(got)}`);
					}
					if (c.anchor) {
						expect(got).toBe(c.expected);
					}
				},
				timeoutMs
			);
		}

		it.skipIf(!hasApiKey())(
			`aggregate accuracy across the labeled set is >= ${threshold}`,
			() => {
				if (missed.length) {
					console.log(`[${suiteName}] missed:\n${missed.join("\n")}`);
				}
				expect(
					correct / cases.length,
					`missed:\n${missed.join("\n")}`
				).toBeGreaterThanOrEqual(threshold);
			}
		);
	});
}
