/**
 * Generate (#997): the one tap that holds credits and starts a piece. The
 * cheap checks come first, then the words check (#999), which needs the
 * network and so makes generate an action, then the hold, which repeats
 * the cheap checks so two taps can't both pass. Later tickets add their
 * checks to `answerBefore` and their outcomes to `generateResult` (the
 * daily cap, the pause, a stale tap).
 */
import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	action,
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { checkPieceWords } from "../ai/pieces/check";
import { CRISIS_RESOURCES, type TalkPeak } from "../ai/safeguard";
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
import { PIECES_PER_DAY, piecesToday, spendWordsCheck } from "./limits";
import { countPiece, makePause } from "./pause";
import { PIECE_MODEL_ID } from "./prompt";
import { startNext } from "./queue";
import { countRefusal } from "./refusals";

/**
 * What a generate did. `started`: the piece is held and on its way (a
 * repeated tap returns the same piece). `busy`: another piece is still
 * making. `short`: the balance can't cover the price. `priceChanged`: the
 * price shown isn't the server's. `refused`: Xolace won't make a piece
 * from these words. `crisis`: the words read as a crisis; the app opens
 * the care sheet. `unavailable`: the words couldn't be checked just now.
 * `limit`: the maker has made today's pieces (#1002). `checksSpent`: their
 * words were checked as many times today as a day allows, made or not.
 * `paused`: staff paused Make, by the switch or the monthly ceiling (#1003).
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
	v.object({ outcome: v.literal("paused") })
);

type GenerateResult = Infer<typeof generateResult>;

/** The maker's piece still waiting or being made, if any: one at a time. */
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
	lengthS: v.number(),
	price: v.number(),
	requestId: v.string(),
};
const tapValidator = v.object(tapArgs);
type Tap = Infer<typeof tapValidator>;

/**
 * The answer a tap gets before any words are checked, or null when it may
 * go on: a repeated tap, Make paused (#1003), another piece making, today's
 * pieces, the price shown. The balance is the caller's: `gate` reads it, `hold` refills it.
 */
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

/**
 * The checks a tap can fail without spending a words check; a tap that
 * passes them spends one of the day's (#1002), or gets `checksSpent`.
 */
export const gate = internalMutation({
	args: tapArgs,
	handler: async (ctx, tap) => {
		const { profile } = await requireAuth(ctx);
		const now = Date.now();
		const answer = await answerBefore(ctx, profile, tap, now);
		if (answer) {
			return answer;
		}
		// The balance as it reads now; the hold refills for real.
		const { total } = await readCredits(ctx, profile, now);
		const price = piecePrice(tap.lengthS);
		if (total < price) {
			return { outcome: "short" as const, price, total };
		}
		return (await spendWordsCheck(ctx, profile, now))
			? null
			: { outcome: "checksSpent" as const };
	},
	returns: v.union(v.null(), generateResult),
});

/**
 * A maker's words read as a crisis: one `"piece"` escalation a day, with
 * the check's trigger as evidence and never the words.
 */
export async function escalatePiece(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	peak?: TalkPeak
) {
	await raiseEscalation(ctx, {
		actionTaken: "crisis_line_presented",
		emotionalProfileId: profileId,
		resourcesPresented: CRISIS_RESOURCES,
		source: "piece",
		triggerConfidence: peak?.triggerConfidence ?? 0,
		triggerEvidence: peak?.triggerEvidence ?? "piece check: crisis",
		triggerType: peak?.triggerType ?? "implicit_risk_language",
	});
}

/**
 * Words that won't become a piece (#999): counted by kind for staff, and
 * a crisis raises one `"piece"` escalation a day, with the check's trigger
 * as evidence and never the words. Nothing else is written.
 */
export const turnAway = internalMutation({
	args: {
		kind: v.union(
			v.literal("content"),
			v.literal("unavailable"),
			v.literal("crisis")
		),
		peak: v.optional(talkPeakValidator),
	},
	handler: async (ctx, { kind, peak }) => {
		const { profile } = await requireAuth(ctx);
		const now = Date.now();
		await countRefusal(ctx, kind, now);
		if (kind === "crisis") {
			await escalatePiece(ctx, profile._id, peak);
		}
		return null;
	},
	returns: v.null(),
});

/**
 * The checks again (another tap may have got in while the words were
 * checked), then the piece, its price held under its id, and its place in
 * the queue (#1002). Its making carries on whatever the maker does next:
 * there is no cancel.
 */
export const hold = internalMutation({
	args: {
		...tapArgs,
		description: v.string(),
		lyrics: v.optional(v.string()),
	},
	handler: async (ctx, { description, lyrics, ...tap }) => {
		const { profile } = await requireAuth(ctx);
		const now = Date.now();
		const answer = await answerBefore(ctx, profile, tap, now);
		if (answer) {
			return answer;
		}
		const price = piecePrice(tap.lengthS);
		const { total } = await refill(ctx, profile._id, now);
		if (total < price) {
			return { outcome: "short" as const, price, total };
		}
		const pieceId = await ctx.db.insert("pieces", {
			description,
			emotionalProfileId: profile._id,
			// A piece with lyrics is sung; without, an instrumental (#1000).
			instrumental: lyrics === undefined,
			lengthS: tap.lengthS,
			...(lyrics !== undefined && { lyrics }),
			modelId: PIECE_MODEL_ID,
			origin: "make",
			price,
			requestedAt: now,
			requestId: tap.requestId,
			state: "waiting",
		});
		const holdId = await holdFixed(ctx, {
			amount: price,
			kind: "piece",
			now,
			profileId: profile._id,
			subject: pieceId,
		});
		await ctx.db.patch("pieces", pieceId, { holdId });
		await countPiece(ctx, { lengthS: tap.lengthS, requestedAt: now });
		// Into a free slot now, or waiting for one (#1002).
		await startNext(ctx, now);
		return { outcome: "started" as const, pieceId };
	},
	returns: generateResult,
});

/**
 * Checks, in order: who's asking, a repeated tap, Make paused (#1003),
 * another piece making, today's pieces (#1002), the price shown, the
 * balance, then the words (#999): the description and the lyrics together
 * (#1000). Only words that pass are held. Blank or no lyrics make an
 * instrumental.
 */
export const generate = action({
	args: {
		...tapArgs,
		description: v.string(),
		lyrics: v.optional(v.string()),
	},
	handler: async (
		ctx,
		{ description: words, lyrics: sung, ...tap }
	): Promise<GenerateResult> => {
		const description = words.trim();
		const lyrics = sung?.trim() || undefined;
		if (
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
		const check = await checkPieceWords(
			lyrics ? [description, lyrics] : [description]
		);
		if (check.kind !== "pass") {
			await ctx.runMutation(internal.pieces.make.turnAway, {
				kind: check.kind,
				...(check.kind === "crisis" && check.peak && { peak: check.peak }),
			});
			return { outcome: check.kind === "content" ? "refused" : check.kind };
		}
		return await ctx.runMutation(internal.pieces.make.hold, {
			...tap,
			description,
			lyrics,
		});
	},
	returns: generateResult,
});
