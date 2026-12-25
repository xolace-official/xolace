import { vi } from "vitest";

/** Longer than any request is given. */
export const NEVER = 60_000;

/** What OpenAI answers, how long it takes, and what it was sent. */
export const openai = {
	decisions: {
		after: 0,
		answers: {} as Record<string, number>,
		refused: [] as string[],
		status: 200,
	},
	moderation: {
		after: 0,
		scores: {} as Record<string, number | undefined>,
		status: 200,
	},
	requests: [] as { body: string; url: string }[],
};

export const bytesOf = (text: string) => new TextEncoder().encode(text).length;
/** OpenAI's limit on an `input_json` part. */
export const MOST_JSON = 256 * 1024;

export interface Asked {
	input: { content: { data?: unknown; text?: string }[]; role: string }[];
	questions: { name: string }[];
}
export const evidenceIn = ({ input }: Asked) =>
	input.find(({ role }) => role === "user")?.content[0]?.data;

/** What moderation scores every message on, at next to nothing. */
const CLEAN = Object.fromEntries(
	[
		"harassment/threatening",
		"self-harm",
		"self-harm/instructions",
		"self-harm/intent",
		"sexual",
		"sexual/minors",
		"violence",
	].map((name) => [name, 0.001])
);

function answerTo(url: string, body: string): Response {
	if (url.endsWith("/moderations")) {
		const { scores, status } = openai.moderation;
		return Response.json(
			status === 200
				? {
						model: "omni-moderation-test",
						results: [
							{
								categories: {},
								category_scores: { ...CLEAN, ...scores },
								flagged: false,
							},
						],
					}
				: { error: { message: `Bad input: ${body}` } },
			{ status }
		);
	}
	const { answers, refused } = openai.decisions;
	const asked = JSON.parse(body) as Asked;
	const tooLong = bytesOf(JSON.stringify(evidenceIn(asked))) > MOST_JSON;
	const status = tooLong ? 400 : openai.decisions.status;
	return Response.json(
		status === 200
			? {
					answers: asked.questions.map(({ name }) =>
						refused.includes(name)
							? { name, type: "refusal" }
							: {
									name,
									probability: answers[name] ?? 0.01,
									type: "predicate",
								}
					),
					model: "gpt-6-luna",
				}
			: { error: { message: `Bad input: ${body}` } },
		{ status }
	);
}

const fakeFetch = (url: string, init: RequestInit) => {
	const body = String(init.body);
	openai.requests.push({ body, url });
	const { after } = url.endsWith("/moderations")
		? openai.moderation
		: openai.decisions;
	return new Promise<Response>((resolve, reject) => {
		init.signal?.addEventListener("abort", () =>
			reject(new DOMException("Aborted", "AbortError"))
		);
		setTimeout(() => resolve(answerTo(url, body)), after);
	});
};

/** A fresh fake of OpenAI for each test: moderation answers at 100 ms, Decisions at 300. */
export function fakeOpenai() {
	vi.stubEnv("OPENAI_API_KEY", "test-key");
	vi.stubGlobal("fetch", fakeFetch);
	openai.decisions = { after: 300, answers: {}, refused: [], status: 200 };
	openai.moderation = { after: 100, scores: {}, status: 200 };
	openai.requests = [];
}
