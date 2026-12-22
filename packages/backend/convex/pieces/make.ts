import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	action,
	internalMutation,
	type MutationCtx,
	mutation,
	type QueryCtx,
} from "../_generated/server";
import { checkPieceWords } from "../ai/pieces/check";
import { resourcesFor } from "../ai/safeguard";
import { holdFixed, readCredits, refill } from "../credits/credits";
import { raiseEscalation } from "../escalation/events";
import { requireAuth } from "../lib/auth";
import {
	PIECE_DESCRIPTION_MAX_CHARS,
	PIECE_LENGTHS_S,
	PIECE_LYRICS_MAX_CHARS,
	piecePrice,
} from "../lib/shared";
import { talkPeakValidator } from "../lib/validators";
import { countryOf } from "../preferences/country";
import {
	captureBlocked,
	capturePiece,
	captureRefused,
	planOf,
} from "./analytics";
import { linkableTwig } from "./kindling";
import { PIECES_PER_DAY, piecesToday, spendWordsCheck } from "./limits";
import { countPiece, makePause } from "./pause";
import { PIECE_MODEL_ID, sectionsLyrics } from "./prompt";
import { startNext } from "./queue";
import { countRefusal } from "./refusals";
import { sectionsWords, validSections } from "./sections";
import {
	type PieceComposed,
	pieceComposedValidator,
	pieceSectionsValidator,
} from "./validators";

/**
 * What a generate did. `started`: the piece is held and on its way (a
 * repeated tap returns the same piece). `busy`: another piece is still
 * making. `short`: the balance can't cover the price. `priceChanged`: the
 * price shown isn't the server's. `refused`: Xolace won't make a piece
 * from these words. `crisis`: the words read as a crisis; the app opens
 * the care sheet. `unavailable`: the words couldn't be checked just now.
 * `limit`: the maker has made today's pieces. `checksSpent`: their
 * words were checked as many times today as a day allows, made or not.
 * `paused`: staff paused Make, by the switch or the monthly ceiling.
 * `stale`: the tap reached the server too long after it was made, e.g. sent
 * offline and held by the client until it was back.
 * Nothing is held for any but `started`.
 */
const generateResult = v.union(
	v.object({ outcome: v.literal("started"), pieceId: v.id("pieces") }),
	v.object({ outcome: v.literal("busy"), pieceId: v.id("pieces") }),
	v.object({
		outcome: v.literal("short"),
		price: v.number(),
		total: v.number(),
	}),
	v.object({ outcome: v.literal("priceChanged"), price: v.number() }),
	v.object({ outcome: v.literal("refused") }),
	v.object({ outcome: v.literal("crisis") }),
	v.object({ outcome: v.literal("unavailable") }),
	v.object({ outcome: v.literal("limit") }),
	v.object({ outcome: v.literal("checksSpent") }),
	v.object({ outcome: v.literal("paused") }),
	v.object({ outcome: v.literal("stale") })
);

type GenerateResult = Infer<typeof generateResult>;
export type GenerateOutcome = GenerateResult["outcome"];

export const PIECE_TAP_MAX_AGE_MS = 60_000;

/**
 * The server's clock, so the app can send `tappedAt` on it: a
 * phone whose own clock runs a minute slow would otherwise have every tap
 * refused as stale. A mutation, never a query: a query's result is cached
 * and its time would go stale with it.
 */
export const clock = mutation({
	args: {},
	handler: async (ctx) => {
		await requireAuth(ctx);
		return Date.now();
	},
	returns: v.number(),
});

export async function makingPiece(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
) {
	for (const state of ["waiting", "making"] as const) {
		const piece = await ctx.db
			.query("pieces")
			.withIndex("by_emotionalProfileId_and_state", (q) =>
				q.eq("emotionalProfileId", profileId).eq("state", state)
			)
			.first();
		if (piece) {
			return piece;
		}
	}
	return null;
}

const tapArgs = {
	/** Tapped from "Make a piece for this kit" (#1239): the piece's origin. */
	forKit: v.optional(v.literal(true)),
	lengthS: v.number(),
	price: v.number(),
	requestId: v.string(),
	/**
	 * The Kindling twig "Make one for this" was tapped on: the
	 * piece is made for it, and the twig points back at it. Only the
	 * maker's own music twig, and one piece per twig.
	 */
	twigId: v.optional(v.id("path_steps")),
};
const tapValidator = v.object(tapArgs);
type Tap = Infer<typeof tapValidator>;

function originOf(tap: Tap): Doc<"pieces">["origin"] {
	if (tap.twigId) {
		return "kindling";
	}
	return tap.forKit ? "kit" : "make";
}

async function answerBefore(
	ctx: QueryCtx,
	profile: Doc<"emotional_profiles">,
	tap: Tap,
	now: number
): Promise<GenerateResult | null> {
	const profileId = profile._id;
	const repeated = await ctx.db
		.query("pieces")
		.withIndex("by_emotionalProfileId_and_requestId", (q) =>
			q.eq("emotionalProfileId", profileId).eq("requestId", tap.requestId)
		)
		.first();
	if (repeated) {
		return { outcome: "started", pieceId: repeated._id };
	}
	if (tap.twigId) {
		const twig = await linkableTwig(ctx, profileId, tap.twigId);
		if (!twig) {
			throw new ConvexError({
				code: "invalid_piece",
				message: "That twig can't have a piece made for it.",
			});
		}
		if (twig.existing) {
			return { outcome: "started", pieceId: twig.existing };
		}
	}
	if (await makePause(ctx, now)) {
		return { outcome: "paused" };
	}
	const making = await makingPiece(ctx, profileId);
	if (making) {
		return { outcome: "busy", pieceId: making._id };
	}
	if ((await piecesToday(ctx, profile, now)) >= PIECES_PER_DAY) {
		return { outcome: "limit" };
	}
	const price = piecePrice(tap.lengthS);
	if (tap.price !== price) {
		return { outcome: "priceChanged", price };
	}
	return null;
}

async function gateAnswer(
	ctx: MutationCtx,
	profile: Doc<"emotional_profiles">,
	tap: Tap,
	now: number
): Promise<GenerateResult | null> {
	const answer = await answerBefore(ctx, profile, tap, now);
	if (answer) {
		return answer;
	}
	const { total } = await readCredits(ctx, profile, now);
	const price = piecePrice(tap.lengthS);
	if (total < price) {
		return { outcome: "short", price, total };
	}
	return (await spendWordsCheck(ctx, profile, now))
		? null
		: { outcome: "checksSpent" };
}

export const gate = internalMutation({
	args: tapArgs,
	handler: async (ctx, tap) => {
		const { profile } = await requireAuth(ctx);
		const now = Date.now();
		const answer = await gateAnswer(ctx, profile, tap, now);
		if (answer) {
			await captureBlocked(ctx, profile._id, answer.outcome, tap.lengthS);
		}
		return answer;
	},
	returns: v.union(v.null(), generateResult),
});

export const turnAway = internalMutation({
	args: {
		kind: v.union(
			v.literal("content"),
			v.literal("unavailable"),
			v.literal("crisis")
		),
		lengthS: v.optional(v.number()),
		peak: v.optional(talkPeakValidator),
	},
	handler: async (ctx, { kind, lengthS, peak }) => {
		const { profile } = await requireAuth(ctx);
		const now = Date.now();
		await countRefusal(ctx, kind, now);
		if (lengthS !== undefined) {
			await captureRefused(ctx, profile._id, kind, lengthS);
		}
		if (kind === "crisis") {
			await raiseEscalation(ctx, {
				actionTaken: "crisis_line_presented",
				emotionalProfileId: profile._id,
				resourcesPresented: resourcesFor(
					"crisis",
					await countryOf(ctx, profile._id)
				),
				source: "piece",
				triggerConfidence: peak?.triggerConfidence ?? 0,
				triggerEvidence: peak?.triggerEvidence ?? "piece check: crisis",
				triggerType: peak?.triggerType ?? "implicit_risk_language",
			});
		}
		return null;
	},
	returns: v.null(),
});

export const hold = internalMutation({
	args: {
		...tapArgs,
		composed: v.optional(pieceComposedValidator),
		description: v.string(),
		lyrics: v.optional(v.string()),
		madeFrom: v.optional(v.id("pieces")),
		sections: v.optional(pieceSectionsValidator),
	},
	handler: async (
		ctx,
		{ composed, description, lyrics, madeFrom, sections, ...tap }
	) => {
		const { profile } = await requireAuth(ctx);
		const now = Date.now();
		const answer = await answerBefore(ctx, profile, tap, now);
		if (answer) {
			await captureBlocked(ctx, profile._id, answer.outcome, tap.lengthS);
			return answer;
		}
		const price = piecePrice(tap.lengthS);
		const { total } = await refill(ctx, profile._id, now);
		if (total < price) {
			await captureBlocked(ctx, profile._id, "short", tap.lengthS);
			return { outcome: "short" as const, price, total };
		}
		const origin = originOf(tap);
		const earlier = madeFrom && (await ctx.db.get("pieces", madeFrom));
		const pieceId = await ctx.db.insert("pieces", {
			description,
			emotionalProfileId: profile._id,
			instrumental: lyrics === undefined,
			lengthS: tap.lengthS,
			...(lyrics !== undefined && { lyrics }),
			...(earlier?.emotionalProfileId === profile._id && {
				madeFrom: earlier._id,
			}),
			modelId: PIECE_MODEL_ID,
			...(sections && { sections }),
			origin,
			price,
			requestedAt: now,
			requestId: tap.requestId,
			state: "waiting",
			...(tap.twigId && { twigId: tap.twigId }),
		});
		if (tap.twigId) {
			await ctx.db.patch("path_steps", tap.twigId, { pieceId });
		}
		const holdId = await holdFixed(ctx, {
			amount: price,
			kind: "piece",
			now,
			profileId: profile._id,
			subject: pieceId,
		});
		await ctx.db.patch("pieces", pieceId, { holdId });
		await countPiece(ctx, { lengthS: tap.lengthS, requestedAt: now });
		await startNext(ctx, now);
		await capturePiece(ctx, "piece_started", profile._id, async () => ({
			...startedFlags(composed, { lyrics, sections }),
			length_s: tap.lengthS,
			made_again: earlier?.emotionalProfileId === profile._id,
			origin: origin === "make" ? "make_tab" : origin,
			pieceId,
			plan: await planOf(ctx, profile._id),
			price,
		}));
		return { outcome: "started" as const, pieceId };
	},
	returns: generateResult,
});

function startedFlags(
	composed: PieceComposed | undefined,
	made: { lyrics: string | undefined; sections: unknown }
) {
	let lyrics: "none" | "own" | "drafted" = "own";
	if (made.lyrics === undefined) {
		lyrics = "none";
	} else if (composed?.lyricsDrafted) {
		lyrics = "drafted";
	}
	return {
		edited_description: composed?.editedDescription === true,
		edited_lyrics: composed?.editedLyrics === true,
		edited_sections: composed?.editedSections === true,
		instrumental: made.lyrics === undefined,
		lyrics,
		sections_edited: made.sections !== undefined,
		words_reused: composed?.wordsReused === true,
	};
}

/**
 * Checks, in order: a tap that arrived more than a minute late,
 * who's asking, a repeated tap, Make paused,
 * another piece making, today's pieces, the price shown, the
 * balance, then the words: the description and the lyrics together,
 * or with a section plan the description and every word
 * of the plan. Only words that pass are held. Blank or no lyrics make an
 * instrumental; with a plan, the lines in its sections are the lyrics, and
 * a plan with none is an instrumental. The plan is stored with the piece.
 * "Make again" is a generate like any other, at the full price and
 * through every check; `madeFrom` names the piece it started from.
 * From Kindling, `twigId` makes it that twig's one piece.
 */
export const generate = action({
	args: {
		...tapArgs,
		/**
		 * How the maker got to these words, for analytics only.
		 * Older apps send none.
		 */
		composed: v.optional(pieceComposedValidator),
		description: v.string(),
		lyrics: v.optional(v.string()),
		madeFrom: v.optional(v.id("pieces")),
		sections: v.optional(pieceSectionsValidator),
		/**
		 * When the maker tapped, by the device's clock. Older apps
		 * send none and are never refused as stale.
		 */
		tappedAt: v.optional(v.number()),
	},
	handler: async (
		ctx,
		{
			composed,
			description: words,
			lyrics: sung,
			madeFrom,
			sections,
			tappedAt,
			...tap
		}
	): Promise<GenerateResult> => {
		if (
			tappedAt !== undefined &&
			Date.now() - tappedAt > PIECE_TAP_MAX_AGE_MS
		) {
			return { outcome: "stale" };
		}
		const description = words.trim();
		const lyrics = sections
			? sectionsLyrics(sections)
			: sung?.trim() || undefined;
		if (
			(sections && !validSections(sections)) ||
			!description ||
			description.length > PIECE_DESCRIPTION_MAX_CHARS ||
			(lyrics?.length ?? 0) > PIECE_LYRICS_MAX_CHARS ||
			!(PIECE_LENGTHS_S as readonly number[]).includes(tap.lengthS)
		) {
			throw new ConvexError({
				code: "invalid_piece",
				message: "A piece needs words and one of the offered lengths.",
			});
		}
		const answer = await ctx.runMutation(internal.pieces.make.gate, tap);
		if (answer) {
			return answer;
		}
		const check = await checkPieceWords([
			description,
			...(sections ? [sectionsWords(sections)] : []),
			...(!sections && lyrics ? [lyrics] : []),
		]);
		if (check.kind !== "pass") {
			await ctx.runMutation(internal.pieces.make.turnAway, {
				kind: check.kind,
				lengthS: tap.lengthS,
				...(check.kind === "crisis" && check.peak && { peak: check.peak }),
			});
			return { outcome: check.kind === "content" ? "refused" : check.kind };
		}
		return await ctx.runMutation(internal.pieces.make.hold, {
			...tap,
			composed,
			description,
			lyrics,
			madeFrom,
			sections,
		});
	},
	returns: generateResult,
});
