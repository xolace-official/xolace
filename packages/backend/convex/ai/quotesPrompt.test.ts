import { describe, expect, it } from "vitest";
import { type QuoteReply, selectReplyContext } from "./quotesPrompt";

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
