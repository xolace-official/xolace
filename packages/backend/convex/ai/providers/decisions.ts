/** A yes-or-no question, answered with how likely a yes is. */
export interface Predicate {
	instructions: string;
	/** Names its answer. */
	name: string;
}

export interface Probabilities {
	model: string;
	/** By question. One it refused to answer is missing. */
	scores: Record<string, number>;
}

const MODEL = "gpt-6-luna";
const TIMEOUT_MS = 10_000;

interface Answer {
	name: string;
	probability?: number;
	type: string;
}

/**
 * Asks OpenAI's Decisions API these questions about `evidence`, which `briefing` tells it how
 * to read. Null when it gave no answer. Logs what kind of failure it was and nothing more: an
 * error can quote the evidence back.
 */
export async function askPredicates(
	briefing: string,
	evidence: object,
	questions: readonly Predicate[]
): Promise<Probabilities | null> {
	const apiKey = process.env.OPENAI_API_KEY;
	if (!apiKey) {
		console.warn("OPENAI_API_KEY not set, skipping the Decisions API");
		return null;
	}
	try {
		const response = await fetch("https://api.openai.com/v1/decisions", {
			body: JSON.stringify({
				input: [
					{
						content: [{ text: briefing, type: "input_text" }],
						role: "developer",
					},
					{ content: [{ data: evidence, type: "input_json" }], role: "user" },
				],
				model: MODEL,
				questions: questions.map(({ instructions, name }) => ({
					instructions,
					name,
					type: "predicate",
				})),
			}),
			headers: {
				Authorization: `Bearer ${apiKey}`,
				"Content-Type": "application/json",
			},
			method: "POST",
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		if (!response.ok) {
			console.error(`Decisions API returned ${response.status}`);
			return null;
		}
		const { answers, model } = (await response.json()) as {
			answers: Answer[];
			model: string;
		};
		const scores: Record<string, number> = {};
		for (const { name, probability } of answers) {
			if (typeof probability === "number") {
				scores[name] = probability;
			}
		}
		return { model, scores };
	} catch (error) {
		console.error("Decisions API failed:", nameOf(error));
		return null;
	}
}

const nameOf = (error: unknown) =>
	error instanceof Error ? error.name : "unknown";
