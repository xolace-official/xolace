// @vitest-environment edge-runtime
/**
 * The nightly curated quote pick, pinned as it behaves: an unseen quote of the
 * person's themes, else any unseen one, else any at all. It reads
 * `quote_themes` rather than the whole library, and still picks on a
 * deployment whose quotes predate that table (before the backfill).
 */
import { describe, expect, it, vi } from "vitest";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { addQuoteThemes } from "./quotes";
import { asNewUser, type SeededUser } from "./test/harness.helpers";
import { aggregatesMock } from "./test/mocks.helpers";
import { must } from "./test/must.helpers";

vi.mock("./lib/aggregates", () => aggregatesMock());

interface QuoteIn {
	text: string;
	themes: string[];
}

const seedQuotes = (user: SeededUser, quotes: QuoteIn[], force?: boolean) =>
	user.root.mutation(internal.quotes.seed, { force, quotes });

const idsByText = (user: SeededUser) =>
	user.root.run(async (ctx) => {
		const rows = await ctx.db.query("quotes").take(100);
		return Object.fromEntries(rows.map((r) => [r.text, r._id])) as Record<
			string,
			Id<"quotes">
		>;
	});

const pick = async (
	user: SeededUser,
	themes: string[],
	shownQuoteIds: Id<"quotes">[] = []
) =>
	(
		await user.root.query(internal.quotes.pickCuratedQuote, {
			emotionalProfileId: user.profileId,
			shownQuoteIds,
			themes,
		})
	)?.text;

describe("quotes.pickCuratedQuote", () => {
	it("reaches quotes with no listed theme once the others are seen", async () => {
		const user = await asNewUser();
		await seedQuotes(user, [
			{ text: "hope", themes: ["hope"] },
			{ text: "custom", themes: ["custom"] },
		]);
		const ids = await idsByText(user);

		expect(await pick(user, [], [ids.hope])).toBe("custom");
		expect(await pick(user, ["hope"], [ids.hope])).toBe("custom");
	});

	it("picks an unseen quote of the person's themes", async () => {
		const user = await asNewUser();
		await seedQuotes(user, [
			{ text: "hope-seen", themes: ["hope"] },
			{ text: "hope-new", themes: ["hope", "growth"] },
			{ text: "fear", themes: ["fear"] },
		]);
		const ids = await idsByText(user);

		expect(await pick(user, ["hope"], [ids["hope-seen"]])).toBe("hope-new");
	});

	it("still picks once every quote has been seen", async () => {
		const user = await asNewUser();
		await seedQuotes(user, [{ text: "only", themes: ["hope"] }]);
		const ids = await idsByText(user);

		expect(await pick(user, ["hope"], [ids.only])).toBe("only");
	});

	describe("before the theme backfill", () => {
		/** Quotes written the old way, with no `quote_themes` rows. */
		const insertBare = (user: SeededUser, quotes: QuoteIn[]) =>
			user.root.run(async (ctx) => {
				for (const q of quotes) {
					await ctx.db.insert("quotes", { language: "en", ...q });
				}
			});

		it("still reaches the older quotes when a new one was seeded first", async () => {
			const user = await asNewUser();
			await insertBare(user, [{ text: "old", themes: ["hope"] }]);
			await seedQuotes(user, [{ text: "new", themes: ["fear"] }], true);
			const ids = await idsByText(user);

			expect(await pick(user, [], [ids.new])).toBe("old");
			expect(await pick(user, ["hope"])).toBe("old");
		});

		it("the backfill writes each missing row once, however often it runs", async () => {
			const user = await asNewUser();
			await insertBare(user, [{ text: "a", themes: ["hope", "growth"] }]);
			const themes = await user.root.run(async (ctx) => {
				const quote = must(await ctx.db.query("quotes").first(), "the quote");
				await addQuoteThemes(ctx, quote);
				await addQuoteThemes(ctx, quote);
				return (await ctx.db.query("quote_themes").take(100))
					.map((r) => r.theme)
					.sort();
			});
			expect(themes).toEqual(["growth", "hope"]);
		});
	});
});
