export interface ModerationCategories {
	harassment: boolean;
	"harassment/threatening": boolean;
	hate: boolean;
	"hate/threatening": boolean;
	illicit: boolean;
	"illicit/violent": boolean;
	"self-harm": boolean;
	"self-harm/instructions": boolean;
	"self-harm/intent": boolean;
	sexual: boolean;
	"sexual/minors": boolean;
	violence: boolean;
	"violence/graphic": boolean;
}

export interface ModerationResult {
	categories: ModerationCategories;
	categoryScores: Partial<Record<string, number>>;
	flagged: boolean;
}

export interface ModerationAnswer extends ModerationResult {
	model: string;
}

export const EMPTY_CATEGORIES: ModerationCategories = {
	harassment: false,
	"harassment/threatening": false,
	hate: false,
	"hate/threatening": false,
	illicit: false,
	"illicit/violent": false,
	"self-harm": false,
	"self-harm/instructions": false,
	"self-harm/intent": false,
	sexual: false,
	"sexual/minors": false,
	violence: false,
	"violence/graphic": false,
};

export const MODERATION_UNAVAILABLE: ModerationResult = {
	categories: { ...EMPTY_CATEGORIES },
	categoryScores: {},
	flagged: false,
};

const MODEL = "omni-moderation-latest";
export const MODERATION_TIMEOUT_MS = 10_000;

/** What moderation says, and nothing flagged when it gave no answer. */
export async function moderateInput(
	text: string,
	signal?: AbortSignal
): Promise<ModerationResult> {
	return (await requestModeration(text, signal)) ?? MODERATION_UNAVAILABLE;
}

/**
 * Null when it gave no answer, so a caller can tell that from a clean one. Logs what kind
 * of failure it was and nothing more: an error can quote the text back.
 */
export async function requestModeration(
	text: string,
	signal?: AbortSignal
): Promise<ModerationAnswer | null> {
	const apiKey = process.env.OPENAI_API_KEY;
	if (!apiKey) {
		console.warn("OPENAI_API_KEY not set, skipping moderation");
		return null;
	}

	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), MODERATION_TIMEOUT_MS);
	const stop = () => controller.abort();
	signal?.addEventListener("abort", stop, { once: true });
	try {
		const response = await fetch("https://api.openai.com/v1/moderations", {
			body: JSON.stringify({
				input: text,
				model: MODEL,
			}),
			headers: {
				Authorization: `Bearer ${apiKey}`,
				"Content-Type": "application/json",
			},
			method: "POST",
			signal: controller.signal,
		});

		if (!response.ok) {
			console.error(
				`Moderation API returned ${response.status}: ${response.statusText}`
			);
			return null;
		}

		const data = await response.json();
		const result = data.results?.[0];

		if (!result) {
			console.error("Moderation API returned no results");
			return null;
		}

		return {
			categories: { ...EMPTY_CATEGORIES, ...result.categories },
			categoryScores: result.category_scores ?? {},
			flagged: result.flagged ?? false,
			model: data.model ?? MODEL,
		};
	} catch (error) {
		console.error(
			"Moderation API error:",
			error instanceof Error ? error.name : "unknown"
		);
		return null;
	} finally {
		clearTimeout(timeout);
		signal?.removeEventListener("abort", stop);
	}
}
