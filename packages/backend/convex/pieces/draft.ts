/**
 * Draft for me (#1000): Xolace drafts a description, or lyrics, that the
 * maker can keep, edit or throw away. Free, and not a generate: nothing is
 * held and nothing is stored. Any failure hands back `kept`, and the
 * maker's words stay as they were. Lyrics are drafted only from words
 * that pass the words check (#999): a song shouldn't be written around a
 * crisis or around words Xolace wouldn't make a piece from.
 */
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import { action, internalMutation } from "../_generated/server";
import { checkPieceWords } from "../ai/pieces/check";
import { draftDescription, draftLyrics } from "../ai/pieces/drafting";
import { requireAuth } from "../lib/auth";
import {
	PIECE_DESCRIPTION_MAX_CHARS,
	PIECE_LENGTHS_S,
	PIECE_LYRICS_MAX_CHARS,
} from "../lib/shared";
import { talkPeakValidator } from "../lib/validators";
import { spendDraft } from "./limits";
import { escalatePiece } from "./make";

/**
 * What a draft did. `drafted`: the text to put in the field. `kept`: no
 * draft (the model or the check didn't answer, or there was nothing to
 * draft from); the maker's words stay. `spent`: today's drafts are used.
 * `refused`: Xolace won't draft lyrics from these words. `crisis`: the
 * words read as a crisis; the app opens the care sheet.
 */
const drafted = v.object({ outcome: v.literal("drafted"), text: v.string() });
const kept = v.object({ outcome: v.literal("kept") });
const spent = v.object({ outcome: v.literal("spent") });
const descriptionResult = v.union(drafted, kept, spent);
const lyricsResult = v.union(
	drafted,
	kept,
	spent,
	v.object({ outcome: v.literal("refused") }),
	v.object({ outcome: v.literal("crisis") })
);

const KEPT = { outcome: "kept" } as const;
const SPENT = { outcome: "spent" } as const;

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

/** Words that read as a crisis: the escalation, and nothing else written. */
export const escalate = internalMutation({
	args: { peak: v.optional(talkPeakValidator) },
	handler: async (ctx, { peak }) => {
		const { profile } = await requireAuth(ctx);
		await escalatePiece(ctx, profile._id, peak);
		return null;
	},
	returns: v.null(),
});

/** A description of the music, from the maker's description, or from nothing. */
export const description = action({
	args: { description: v.string() },
	handler: async (ctx, args) => {
		const description = args.description.trim();
		if (description.length > PIECE_DESCRIPTION_MAX_CHARS) {
			invalid();
		}
		if (!(await ctx.runMutation(internal.pieces.draft.spend, {}))) {
			return SPENT;
		}
		const text = await draftDescription({ description });
		return text ? { outcome: "drafted" as const, text } : KEPT;
	},
	returns: descriptionResult,
});

/**
 * Lyrics for the music described, sized to the length chosen, keeping any
 * lines the maker wrote. The description (and their lines) are checked
 * first, as generate would.
 */
export const lyrics = action({
	args: {
		description: v.string(),
		lengthS: v.number(),
		lyrics: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		const description = args.description.trim();
		const lyrics = args.lyrics?.trim() || undefined;
		if (
			description.length > PIECE_DESCRIPTION_MAX_CHARS ||
			(lyrics?.length ?? 0) > PIECE_LYRICS_MAX_CHARS ||
			!(PIECE_LENGTHS_S as readonly number[]).includes(args.lengthS)
		) {
			invalid();
		}
		if (!description) {
			return KEPT;
		}
		if (!(await ctx.runMutation(internal.pieces.draft.spend, {}))) {
			return SPENT;
		}
		const check = await checkPieceWords(
			lyrics ? [description, lyrics] : [description]
		);
		if (check.kind === "crisis") {
			await ctx.runMutation(internal.pieces.draft.escalate, {
				...(check.peak && { peak: check.peak }),
			});
			return { outcome: "crisis" as const };
		}
		if (check.kind === "content") {
			return { outcome: "refused" as const };
		}
		if (check.kind === "unavailable") {
			return KEPT;
		}
		const text = await draftLyrics({
			description,
			lengthS: args.lengthS,
			...(lyrics && { lyrics }),
		});
		return text ? { outcome: "drafted" as const, text } : KEPT;
	},
	returns: lyricsResult,
});
