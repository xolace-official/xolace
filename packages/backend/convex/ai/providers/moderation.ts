// --- Types ---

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
	/** Only the categories the API scored: empty when it couldn't answer. */
	categoryScores: Partial<Record<string, number>>;
	flagged: boolean;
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

/**
 * Safe default when moderation API is unavailable.
 * Unflagged — we don't block the pipeline if moderation is down.
 */
export const MODERATION_UNAVAILABLE: ModerationResult = {
	categories: { ...EMPTY_CATEGORIES },
	categoryScores: {},
	flagged: false,
};

// --- API Call ---

/** Stops a hung request, not a slow one: a late verdict still counts where a caller can wait. */
export const MODERATION_TIMEOUT_MS = 10_000;

/**
 * Obtains a moderation assessment for the provided text using OpenAI's moderation API.
 *
 * On error, past {@link MODERATION_TIMEOUT_MS}, once `signal` aborts, or when the API key is not set, returns `MODERATION_UNAVAILABLE` (which has `flagged: false`, all category flags set to `false`, and an empty `categoryScores`).
 *
 * @returns A `ModerationResult` with `flagged` indicating whether the text was flagged, `categories` containing all moderation category flags (any missing keys are set to `false`), and `categoryScores` mapping category names to numeric scores.
 */
export async function moderateInput(
	text: string,
	signal?: AbortSignal
): Promise<ModerationResult> {
	const apiKey = process.env.OPENAI_API_KEY;
	if (!apiKey) {
		console.warn("OPENAI_API_KEY not set, skipping moderation");
		return MODERATION_UNAVAILABLE;
	}

	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), MODERATION_TIMEOUT_MS);
	// The caller stopped waiting: drop the request rather than let it run on.
	const stop = () => controller.abort();
	signal?.addEventListener("abort", stop, { once: true });
	try {
		const response = await fetch("https://api.openai.com/v1/moderations", {
			body: JSON.stringify({
				input: text,
				model: "omni-moderation-latest",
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
			return MODERATION_UNAVAILABLE;
		}

		const data = await response.json();
		const result = data.results?.[0];

		if (!result) {
			console.error("Moderation API returned no results");
			return MODERATION_UNAVAILABLE;
		}

		return {
			categories: { ...EMPTY_CATEGORIES, ...result.categories },
			categoryScores: result.category_scores ?? {},
			flagged: result.flagged ?? false,
		};
	} catch (error) {
		console.error("Moderation API error:", error);
		return MODERATION_UNAVAILABLE;
	} finally {
		clearTimeout(timeout);
		signal?.removeEventListener("abort", stop);
	}
}
