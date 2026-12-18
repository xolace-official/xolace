/**
 * Draft for me (#1000): Xolace drafts a description, or lyrics, that the
 * maker can keep, edit or throw away. Free, and not a generate: nothing is
 * held and nothing is stored. Any failure hands back `kept`, and the
 * maker's words stay as they were. Lyrics are drafted only from words
 * that pass the words check (#999): a song shouldn't be written around a
 * crisis or around words Xolace wouldn't make a piece from. Words turned
 * away here are turned away as generate would: counted for staff, and a
 * crisis raises the escalation.
 *
 * The Sections sheet (#1001) drafts a piece's parts the same way, from the
 * same daily drafts: free, nothing held or stored until generate.
 */
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import { action, internalMutation } from "../_generated/server";
import { checkPieceWords } from "../ai/pieces/check";
import {
	draftDescription,
	draftLyrics,
	draftLyricsWithDescription,
	draftSections,
} from "../ai/pieces/drafting";
import { requireAuth } from "../lib/auth";
import {
	PIECE_DESCRIPTION_MAX_CHARS,
	PIECE_LENGTHS_S,
	PIECE_LYRICS_MAX_CHARS,
} from "../lib/shared";
import { spendDraft } from "./limits";
import { pieceSectionsValidator } from "./validators";

/**
 * What a draft did. `drafted`: the text to put in the field. `kept`: no
 * draft (the model or the check didn't answer, or there was nothing to
 * draft from); the maker's words stay. `spent`: today's drafts are used.
 * `refused`: Xolace won't draft lyrics from these words. `crisis`: the
 * words read as a crisis; the app opens the care sheet. Drafted lyrics
 * carry a `description` too when there was none: it fills that field.
 */
const drafted = v.object({ outcome: v.literal("drafted"), text: v.string() });
const lyricsDrafted = v.object({
	description: v.optional(v.string()),
	outcome: v.literal("drafted"),
	text: v.string(),
});
const kept = v.object({ outcome: v.literal("kept") });
const spent = v.object({ outcome: v.literal("spent") });
const descriptionResult = v.union(drafted, kept, spent);
const lyricsResult = v.union(
	lyricsDrafted,
	kept,
	spent,
	v.object({ outcome: v.literal("refused") }),
	v.object({ outcome: v.literal("crisis") })
);

const sectionsResult = v.union(
	v.object({ outcome: v.literal("drafted"), sections: pieceSectionsValidator }),
	kept,
	spent,
	v.object({ outcome: v.literal("refused") }),
	v.object({ outcome: v.literal("crisis") })
);

const KEPT = { outcome: "kept" } as const;
const SPENT = { outcome: "spent" } as const;
/** What the app hears when the words check turns the lyrics draft away. */
const TURNED_AWAY = {
	content: { outcome: "refused" },
	crisis: { outcome: "crisis" },
	unavailable: KEPT,
} as const;

function invalid(): never {
	throw new ConvexError({
		code: "invalid_piece",
		message: "Words past the limit, or a length not offered.",
	});
}

/** Spends one of the maker's drafts for today; false once they're spent. */
export const spend = internalMutation({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		return await spendDraft(ctx, profile, Date.now());
	},
	returns: v.boolean(),
});

/** A description of the music, from the maker's description, or from nothing. */
export const description = action({
	args: { description: v.string() },
	handler: async (ctx, args) => {
		const described = args.description.trim();
		if (described.length > PIECE_DESCRIPTION_MAX_CHARS) {
			invalid();
		}
		if (!(await ctx.runMutation(internal.pieces.draft.spend, {}))) {
			return SPENT;
		}
		const text = await draftDescription({ description: described });
		return text ? { outcome: "drafted" as const, text } : KEPT;
	},
	returns: descriptionResult,
});

/**
 * Lyrics for the music described, sized to the length chosen, keeping any
 * lines the maker wrote. The description (and their lines) are checked
 * first, as generate would. With no description yet, the same one draft
 * writes the description too, and lyrics for it; only the maker's own
 * lines, if any, are checked, as there are no other words of theirs.
 */
export const lyrics = action({
	args: {
		description: v.string(),
		lengthS: v.number(),
		lyrics: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		const described = args.description.trim();
		const ownLines = args.lyrics?.trim() || undefined;
		if (
			described.length > PIECE_DESCRIPTION_MAX_CHARS ||
			(ownLines?.length ?? 0) > PIECE_LYRICS_MAX_CHARS ||
			!(PIECE_LENGTHS_S as readonly number[]).includes(args.lengthS)
		) {
			invalid();
		}
		if (!(await ctx.runMutation(internal.pieces.draft.spend, {}))) {
			return SPENT;
		}
		const words = [described, ownLines].filter((w): w is string => !!w);
		if (words.length > 0) {
			const check = await checkPieceWords(words);
			if (check.kind !== "pass") {
				await ctx.runMutation(internal.pieces.make.turnAway, {
					kind: check.kind,
					...(check.kind === "crisis" && check.peak && { peak: check.peak }),
				});
				return TURNED_AWAY[check.kind];
			}
		}
		if (!described) {
			const drafts = await draftLyricsWithDescription({
				lengthS: args.lengthS,
				...(ownLines && { lyrics: ownLines }),
			});
			return drafts
				? {
						description: drafts.description,
						outcome: "drafted" as const,
						text: drafts.lyrics,
					}
				: KEPT;
		}
		const text = await draftLyrics({
			description: described,
			lengthS: args.lengthS,
			...(ownLines && { lyrics: ownLines }),
		});
		return text ? { outcome: "drafted" as const, text } : KEPT;
	},
	returns: lyricsResult,
});

/**
 * A piece's parts (Intro, Verse, Chorus…), their relative lengths and
 * styles, and the styles for the whole of it, for the Sections sheet. With
 * Lyrics on, the sung parts get lines (the maker's own, laid in as
 * written, or drafted), so the words are checked first as for lyrics; an
 * instrumental's parts carry no words and skip the check.
 */
export const sections = action({
	args: {
		description: v.string(),
		lengthS: v.number(),
		lyrics: v.optional(v.string()),
		sung: v.boolean(),
	},
	handler: async (ctx, args) => {
		const described = args.description.trim();
		const ownLines = (args.sung && args.lyrics?.trim()) || undefined;
		if (
			described.length > PIECE_DESCRIPTION_MAX_CHARS ||
			(args.lyrics?.trim().length ?? 0) > PIECE_LYRICS_MAX_CHARS ||
			!(PIECE_LENGTHS_S as readonly number[]).includes(args.lengthS)
		) {
			invalid();
		}
		if (!described) {
			return KEPT;
		}
		if (!(await ctx.runMutation(internal.pieces.draft.spend, {}))) {
			return SPENT;
		}
		if (args.sung) {
			const check = await checkPieceWords(
				ownLines ? [described, ownLines] : [described]
			);
			if (check.kind !== "pass") {
				await ctx.runMutation(internal.pieces.make.turnAway, {
					kind: check.kind,
					...(check.kind === "crisis" && check.peak && { peak: check.peak }),
				});
				return TURNED_AWAY[check.kind];
			}
		}
		const plan = await draftSections({
			description: described,
			lengthS: args.lengthS,
			sung: args.sung,
			...(ownLines && { lyrics: ownLines }),
		});
		return plan ? { outcome: "drafted" as const, sections: plan } : KEPT;
	},
	returns: sectionsResult,
});
