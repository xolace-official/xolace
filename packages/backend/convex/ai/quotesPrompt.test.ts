import { describe, expect, it } from "vitest";
import {
	parseQuoteResponse,
	type QuoteReply,
	REPLY_CONTEXT_COUNT,
	REPLY_CONTEXT_WINDOW_DAYS,
	selectReplyContext,
} from "./quotesPrompt";

const now = new Date("2026-07-07T00:00:00Z").getTime();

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
	});
});

describe("parseQuoteResponse", () => {
	it("reads a bare JSON object", () => {
		const parsed = parseQuoteResponse(
			'{"seeds":["a","b"],"quote":"  You are not the storm.  "}'
		);
		expect(parsed).toEqual({
			quote: "You are not the storm.",
			seeds: ["a", "b"],
		});
	});

	it("tolerates fences and surrounding prose", () => {
		const raw =
			'Here you go:\n```json\n{"seeds":["a"],"quote":"Stillness is not surrender."}\n```';
		expect(parseQuoteResponse(raw)?.quote).toBe("Stillness is not surrender.");
	});

	it("reads the title from the widened envelope", () => {
		const parsed = parseQuoteResponse(
			'{"seeds":["a"],"title":"  Soft animal  ","quote":"A line."}'
		);
		expect(parsed).toEqual({
			quote: "A line.",
			seeds: ["a"],
			title: "Soft animal",
		});
	});

	it("keeps the quote when the title is missing, empty, or not a string", () => {
		expect(
			parseQuoteResponse('{"seeds":["a"],"quote":"A line."}')?.title
		).toBeUndefined();
		expect(
			parseQuoteResponse('{"title":"","quote":"A line."}')?.title
		).toBeUndefined();
		expect(parseQuoteResponse('{"title":7,"quote":"A line."}')?.quote).toBe(
			"A line."
		);
	});

	it("returns null for unusable responses", () => {
		expect(parseQuoteResponse("You are not the storm.")).toBeNull();
		expect(parseQuoteResponse('{"seeds":["a"],"quote":""}')).toBeNull();
		expect(parseQuoteResponse('{"seeds":["a"], quote:}')).toBeNull();
	});
});
