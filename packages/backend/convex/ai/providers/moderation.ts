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

export const MODERATION_TIMEOUT_MS = 10_000;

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
