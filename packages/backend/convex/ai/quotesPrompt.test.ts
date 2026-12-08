import { describe, expect, it } from "vitest";
import {
	buildQuotePrompt,
	parseQuoteResponse,
	type QuoteReply,
	type QuoteSession,
	REPLY_CONTEXT_COUNT,
	REPLY_CONTEXT_MAX_CHARS,
	REPLY_CONTEXT_WINDOW_DAYS,
	selectReplyContext,
} from "./quotesPrompt";

const now = new Date("2026-07-07T00:00:00Z").getTime();

const oneSession: QuoteSession[] = [
	{
		granularLabel: "weighed down",
		intensity: 6,
		primaryEmotion: "heavy",
		sessionCreatedAt: now - 24 * 60 * 60 * 1000,
		sessionId: "s1",
		thematicTags: ["work", "sleep"],
	},
];

const baseParams = {
	angleSeed: "stillness",
	now,
	preferredThemes: [] as string[],
	recentQuoteTexts: [] as string[],
	recentQuoteTitles: [] as string[],
	sessions: oneSession,
};

describe("reply context (#314)", () => {
	const day = 24 * 60 * 60 * 1000;
	const reply = (over: Partial<QuoteReply>): QuoteReply => ({
		flagged: false,
		repliedAt: now - day,
		text: "today felt lighter than it has in weeks",
		...over,
	});

	describe("selectReplyContext", () => {
		it("returns the newest replies first, at most REPLY_CONTEXT_COUNT", () => {
			const selected = selectReplyContext(
				[
					reply({ repliedAt: now - 3 * day, text: "third" }),
					reply({ repliedAt: now - 1 * day, text: "first" }),
					reply({ repliedAt: now - 4 * day, text: "fourth" }),
					reply({ repliedAt: now - 2 * day, text: "second" }),
				],
				now
			);

			expect(REPLY_CONTEXT_COUNT).toBe(3);
			expect(selected.map((r) => r.text)).toEqual(["first", "second", "third"]);
		});

		it("drops replies older than the 7-day window, keeping one on the edge", () => {
			const selected = selectReplyContext(
				[
					reply({ repliedAt: now - 6 * day, text: "inside" }),
					reply({
						repliedAt: now - REPLY_CONTEXT_WINDOW_DAYS * day,
						text: "on the edge",
					}),
					reply({ repliedAt: now - 8 * day, text: "outside" }),
				],
				now
			);

			expect(selected.map((r) => r.text)).toEqual(["inside", "on the edge"]);
		});

		it("excludes flagged replies", () => {
			const selected = selectReplyContext(
				[
					reply({ flagged: true, repliedAt: now - day, text: "flagged" }),
					reply({ repliedAt: now - 2 * day, text: "clean" }),
				],
				now
			);

			expect(selected.map((r) => r.text)).toEqual(["clean"]);
		});

		it("truncates each reply to REPLY_CONTEXT_MAX_CHARS with an ellipsis", () => {
			const long = "word ".repeat(200).trim();
			const [selected] = selectReplyContext([reply({ text: long })], now);

			expect(selected.text.length).toBeLessThanOrEqual(
				REPLY_CONTEXT_MAX_CHARS + 1
			);
			expect(selected.text.endsWith("…")).toBe(true);

			const short = selectReplyContext([reply({ text: "  short one  " })], now);
			expect(short[0].text).toBe("short one");
		});

		it("drops blank replies", () => {
			expect(selectReplyContext([reply({ text: "   " })], now)).toEqual([]);
		});
	});

	describe("buildQuotePrompt", () => {
		it("renders the reply block newest first with recency labels, only when replies exist", () => {
			const { userPrompt } = buildQuotePrompt({
				...baseParams,
				renderedProfile: null,
				replies: [
					{ repliedAt: now - day, text: "today felt lighter" },
					{ repliedAt: now - 3 * day, text: "still tired of pretending" },
				],
			});

			expect(userPrompt).toContain("What they wrote back to recent quotes");
			expect(userPrompt).toContain('- "today felt lighter" — 1 day ago');
			expect(userPrompt).toContain(
				'- "still tired of pretending" — 3 days ago'
			);
			expect(userPrompt.indexOf("today felt lighter")).toBeLessThan(
				userPrompt.indexOf("still tired of pretending")
			);

			const none = buildQuotePrompt({ ...baseParams, renderedProfile: null });
			expect(none.userPrompt).not.toContain(
				"What they wrote back to recent quotes"
			);
		});

		it("carries the NEVER line that keeps the register and drops the content", () => {
			const { systemPrompt } = buildQuotePrompt({
				...baseParams,
				renderedProfile: null,
			});
			expect(systemPrompt).toContain("take its register, not its content");
		});
	});
});

describe("parseQuoteResponse", () => {
	it("tolerates fences and surrounding prose", () => {
		const raw =
			'Here you go:\n```json\n{"seeds":["a"],"quote":"Stillness is not surrender."}\n```';
		expect(parseQuoteResponse(raw)?.quote).toBe("Stillness is not surrender.");
	});

	it("returns null for unusable responses", () => {
		expect(parseQuoteResponse("You are not the storm.")).toBeNull();
		expect(parseQuoteResponse('{"seeds":["a"],"quote":""}')).toBeNull();
		expect(parseQuoteResponse('{"seeds":["a"], quote:}')).toBeNull();
	});
});
