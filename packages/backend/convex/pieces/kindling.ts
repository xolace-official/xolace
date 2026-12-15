/**
 * Kindling's offer to make a piece (#1010). A music twig whose track was
 * only a loose match offers "Make one for this", unless the session was
 * flagged by the safeguard at any level, Make is paused, or the twig
 * already has its piece. The draft the composer opens with is written on
 * tap from the stored Understanding's coded fields only; nothing is stored
 * until generate, which links the piece and the twig both ways. One piece
 * per twig: a failed or refused one offers again with the maker's words,
 * a deleted one leaves the twig on its track without offering again.
 */

import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	action,
	internalQuery,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { topicSlug, topicTitle } from "../ai/paths/catalog";
import {
	draftKindlingDescription,
	type KindlingAsk,
} from "../ai/pieces/drafting";
import { requireAuth } from "../lib/auth";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { makePause } from "./pause";
import { pieceSectionsValidator } from "./validators";

/** A twig's piece as Kindling's card shows it: on its way, or ready to play. */
export const twigPieceValidator = v.object({
	_id: v.id("pieces"),
	state: v.union(v.literal("waiting"), v.literal("making"), v.literal("ready")),
});

type TwigPiece = { _id: Id<"pieces">; state: "waiting" | "making" | "ready" };

/** What a twig's card shows of Make: the offer, its piece, or nothing. */
export type TwigMake = { offer?: true; piece?: TwigPiece };

export const isMusicTwig = (actionType: string) =>
	actionType.startsWith("music_topic_");

/** A piece that came to nothing: the twig offers again (#998, #999). */
const cameToNothing = (piece: Doc<"pieces">) =>
	piece.state === "failed" || piece.state === "refused";

/** Whether the safeguard flagged the kindling's session at any level. */
export async function sessionFlagged(
	ctx: QueryCtx,
	sessionId: Id<"sessions">
): Promise<boolean> {
	const u = await ctx.db
		.query("emotional_metadata")
		.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
		.unique();
	const level = u?.safeguardLevel;
	return level !== undefined && level !== "none";
}

/**
 * What a twig shows of Make, given whether its session was flagged and
 * Make is paused (read once per kindling by the caller). The piece shows
 * while waiting, making or ready; a failed or refused one is offered
 * again; a pointer to a deleted piece offers nothing. Only a twig still
 * waiting offers.
 */
export async function twigMake(
	ctx: QueryCtx,
	step: Doc<"path_steps">,
	gates: { flagged: boolean; paused: boolean }
): Promise<{ make: TwigMake; last: Doc<"pieces"> | null }> {
	const piece = step.pieceId ? await ctx.db.get("pieces", step.pieceId) : null;
	if (
		piece?.state === "waiting" ||
		piece?.state === "making" ||
		piece?.state === "ready"
	) {
		return {
			last: null,
			make: { piece: { _id: piece._id, state: piece.state } },
		};
	}
	// Deleted: the twig falls back to its track and doesn't offer again.
	if (step.pieceId && !piece) {
		return { last: null, make: {} };
	}
	const offer =
		step.state === "pending" &&
		isMusicTwig(step.actionType) &&
		step.looseMatch === true &&
		!(gates.flagged || gates.paused);
	return { last: piece, make: offer ? { offer: true } : {} };
}

/** The gates `twigMake` needs, for a kindling with at least one loose music twig. */
export async function kindlingGates(
	ctx: QueryCtx,
	path: Doc<"paths">,
	now: number
) {
	return {
		flagged: await sessionFlagged(ctx, path.sessionId),
		paused: (await makePause(ctx, now)) !== null,
	};
}

/** The maker's own twig in an active kindling, or null (#1010). */
async function ownTwig(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	twigId: Id<"path_steps">
): Promise<{ step: Doc<"path_steps">; path: Doc<"paths"> } | null> {
	const step = await ctx.db.get("path_steps", twigId);
	const path = step ? await ctx.db.get("paths", step.pathId) : null;
	if (
		!(step && path) ||
		path.emotionalProfileId !== profileId ||
		path.status !== "active"
	) {
		return null;
	}
	return { path, step };
}

/**
 * The twig a generate links (#1010): only one its card offers it on, the
 * same rules as `getActive` (a waiting loose music twig, its session not
 * flagged, no piece deleted from it), checked again here so a stale or
 * modified client can't make one elsewhere. Make's pause is left to
 * generate, which answers it with `paused`. `existing`: its piece already
 * on its way or ready, as one piece per twig. Null when no piece may be
 * made for it.
 */
export async function linkableTwig(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	twigId: Id<"path_steps">
): Promise<{ existing: Id<"pieces"> | null } | null> {
	const own = await ownTwig(ctx, profileId, twigId);
	if (!own) {
		return null;
	}
	const { make } = await twigMake(ctx, own.step, {
		flagged: await sessionFlagged(ctx, own.path.sessionId),
		paused: false,
	});
	if (make.piece) {
		return { existing: make.piece._id };
	}
	return make.offer ? { existing: null } : null;
}

/**
 * A failed or refused piece's row is going (✕, Use these words, 7 days):
 * its twig forgets it, so the card offers again instead of reading the
 * gone piece as a deleted one.
 */
export async function forgetOnTwig(ctx: MutationCtx, piece: Doc<"pieces">) {
	if (!piece.twigId) {
		return;
	}
	const step = await ctx.db.get("path_steps", piece.twigId);
	if (step?.pieceId === piece._id) {
		await ctx.db.patch("path_steps", step._id, { pieceId: undefined });
	}
}

/**
 * What the composer opens with for a twig: the coded fields to draft from,
 * the maker's words from a piece that failed or was refused, or nothing
 * (no offer on this twig).
 */
/** The maker's own words from their last piece for the twig, which came to nothing. */
const lastWordsValidator = v.object({
	description: v.string(),
	lengthS: v.number(),
	lyrics: v.optional(v.string()),
	sections: v.optional(pieceSectionsValidator),
});
type LastWords = Infer<typeof lastWordsValidator>;

type Opening =
	| { kind: "ask"; ask: KindlingAsk }
	| { kind: "words"; words: LastWords }
	| { kind: "none" };

const askValidator = v.object({
	granularLabel: v.optional(v.string()),
	intensity: v.number(),
	primaryEmotion: v.string(),
	secondaryEmotion: v.optional(v.string()),
	thematicTags: v.array(v.string()),
	topic: v.string(),
	trackStyle: v.optional(
		v.object({
			arc: v.optional(v.string()),
			beat: v.optional(v.string()),
			energy: v.number(),
			instruments: v.optional(v.array(v.string())),
			valence: v.optional(v.number()),
		})
	),
});

/**
 * Only coded fields reach the draft: the emotions, the granular label,
 * intensity, thematic tags, the twig's topic and the bound track's style.
 * Never `userLanguageTags`, the session's text, its temporal context, the
 * semantic profile or compounding domains.
 */
export const opening = internalQuery({
	args: {
		// When the caller read the clock: a query can't (lib/queryClock.ts).
		now: queryNowArg,
		stepId: v.id("path_steps"),
	},
	handler: async (ctx, { stepId, ...args }): Promise<Opening> => {
		const { profile } = await requireAuth(ctx);
		const own = await ownTwig(ctx, profile._id, stepId);
		if (!own) {
			return { kind: "none" };
		}
		const { path, step } = own;
		const { make, last } = await twigMake(
			ctx,
			step,
			await kindlingGates(ctx, path, clientNow(args.now))
		);
		if (!make.offer) {
			return { kind: "none" };
		}
		if (last) {
			return {
				kind: "words",
				words: {
					description: last.description,
					lengthS: last.lengthS,
					lyrics: last.lyrics,
					sections: last.sections,
				},
			};
		}
		const u = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", path.sessionId))
			.unique();
		if (!u) {
			return { kind: "none" };
		}
		const slug = (step.params as { slug?: string } | null)?.slug;
		const track = slug
			? await ctx.db
					.query("audio_tracks")
					.withIndex("by_slug", (q) => q.eq("slug", slug))
					.unique()
			: null;
		const sound = track?.sound;
		return {
			ask: {
				granularLabel: u.granularLabel,
				intensity: u.intensity,
				primaryEmotion: u.primaryEmotion,
				secondaryEmotion: u.secondaryEmotion,
				thematicTags: u.thematicTags,
				topic: topicTitle(topicSlug(step.actionType)),
				trackStyle: sound && {
					arc: sound.arc,
					beat: sound.beat,
					energy: sound.energy,
					instruments: sound.instruments,
					valence: sound.valence,
				},
			},
			kind: "ask",
		};
	},
	returns: v.union(
		v.object({ ask: askValidator, kind: v.literal("ask") }),
		v.object({ kind: v.literal("words"), words: lastWordsValidator }),
		v.object({ kind: v.literal("none") })
	),
});

/**
 * The description "Make one for this" opens the composer with (#1010), for
 * an instrumental of 1 min: drafted now from the session's coded mood, or
 * the maker's own words, length, lyrics and plan (`again`) when their last
 * piece for this twig failed or was refused. Free and stored nowhere, like Draft for me, and from the same
 * daily drafts. `kept`: no draft (no offer on the twig, or the model
 * didn't answer): the composer opens blank.
 */
type DraftResult =
	| { outcome: "drafted"; text: string }
	| { outcome: "again"; words: LastWords }
	| { outcome: "kept" }
	| { outcome: "spent" };

export const draft = action({
	args: { stepId: v.id("path_steps") },
	handler: async (ctx, { stepId }): Promise<DraftResult> => {
		const open: Opening = await ctx.runQuery(internal.pieces.kindling.opening, {
			now: Date.now(),
			stepId,
		});
		if (open.kind === "none") {
			return { outcome: "kept" };
		}
		if (open.kind === "words") {
			return { outcome: "again", words: open.words };
		}
		if (!(await ctx.runMutation(internal.pieces.draft.spend, {}))) {
			return { outcome: "spent" };
		}
		const text = await draftKindlingDescription(open.ask);
		return text ? { outcome: "drafted", text } : { outcome: "kept" };
	},
	returns: v.union(
		v.object({ outcome: v.literal("drafted"), text: v.string() }),
		v.object({ outcome: v.literal("again"), words: lastWordsValidator }),
		v.object({ outcome: v.literal("kept") }),
		v.object({ outcome: v.literal("spent") })
	),
});
