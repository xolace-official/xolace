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

interface TwigPiece {
	_id: Id<"pieces">;
	state: "waiting" | "making" | "ready";
}

export interface TwigMake {
	offer?: true;
	piece?: TwigPiece;
}

export const isMusicTwig = (actionType: string) =>
	actionType.startsWith("music_topic_");

/** Any level counts, "gentle" too. */
export const isFlagged = (level: Doc<"sessions">["safeguardLevel"]) =>
	level !== undefined && level !== "none";

export const understandingOf = (ctx: QueryCtx, sessionId: Id<"sessions">) =>
	ctx.db
		.query("emotional_metadata")
		.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
		.unique();

export async function sessionFlagged(
	ctx: QueryCtx,
	sessionId: Id<"sessions">
): Promise<boolean> {
	const u = await understandingOf(ctx, sessionId);
	return isFlagged(u?.safeguardLevel);
}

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

export async function forgetOnTwig(ctx: MutationCtx, piece: Doc<"pieces">) {
	if (!piece.twigId) {
		return;
	}
	const step = await ctx.db.get("path_steps", piece.twigId);
	if (step?.pieceId === piece._id) {
		await ctx.db.patch("path_steps", step._id, { pieceId: undefined });
	}
}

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

export const opening = internalQuery({
	args: {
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
