/**
 * Telling a maker their piece is ready, or that it didn't come through
 * (#1005). A notification, not outreach: the maker asked for the piece a
 * minute ago, so it goes straight to their devices with none of outreach's
 * checks, and ignores quiet hours. Only the Pieces switch and the main
 * switch stop it. The app suppresses it in the foreground and shows its own
 * banner instead.
 *
 * Never the lyrics or the description's words: the lock screen is a public
 * surface. A ready piece is named by a title someone chose for it, the
 * maker's or ElevenLabs', else just "Your piece".
 */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { NUDGE_NOTIFICATION_SOUND } from "../lib/notificationSounds";
import { sendPushToProfile } from "../lib/pushNotifications";
import type { PieceNoticeType } from "../lib/shared";
import { capturePiece } from "./analytics";
import { isCleared, newestOf, readyOwn } from "./pieces";

/** The push's `data.type`s, in `lib/shared.ts` for the app's tap handling. */
const READY = "piece_ready" satisfies PieceNoticeType;
const FAILED = "piece_failed" satisfies PieceNoticeType;

/** A ready piece's name when no one chose a title for it. */
const UNTITLED = "Your piece";

/**
 * The title a ready piece goes by on a public surface (the push) and in the
 * app's banner: the maker's, else ElevenLabs', else "Your piece". Never the
 * card's fallback, the description's first words (`titleFrom`).
 */
function publicTitle(piece: Doc<"pieces">): string {
	return piece.renamedTitle ?? (piece.songMetadata?.title?.trim() || UNTITLED);
}

/**
 * What the push says: a ready piece by its `publicTitle`; a failed or
 * refused one (ElevenLabs turned the words away) by the credits it gave
 * back. Null for a piece still on its way.
 */
function pushFor(piece: Doc<"pieces">) {
	const data = { pieceId: piece._id };
	if (piece.state === "ready") {
		return {
			body: "Your piece is ready. Tap to hear it.",
			data: { ...data, type: READY },
			title: publicTitle(piece),
		};
	}
	if (piece.state === "failed" || piece.state === "refused") {
		return {
			body: `Your ${piece.price} credits are back. Your words are waiting if you want to try again.`,
			data: { ...data, type: FAILED },
			title: "Your piece didn't come through",
		};
	}
	return null;
}

async function activeAccount(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<boolean> {
	const user = await ctx.db
		.query("users")
		.withIndex("by_emotional_profile", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.unique();
	return user?.accountStatus === "active";
}

/**
 * Which of the maker's switches stops a pieces push, or null when it may go
 * through: main on, Pieces not off.
 */
async function piecesPushOff(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<"notifications_off" | "pieces_off" | null> {
	const preferences = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.unique();
	const notifications = preferences?.notifications;
	if (!notifications?.enabled) {
		return "notifications_off";
	}
	return notifications.pieces === false ? "pieces_off" : null;
}

/**
 * Scheduled with `runAfter(0)` when a piece settles, so a push that fails
 * never rolls the piece back. Re-reads the piece: one deleted since says
 * nothing.
 */
export const push = internalMutation({
	args: { pieceId: v.id("pieces") },
	handler: async (ctx, { pieceId }) => {
		const piece = await ctx.db.get("pieces", pieceId);
		const notification = piece && pushFor(piece);
		if (!(piece && notification)) {
			return null;
		}
		const to = piece.emotionalProfileId;
		// An account on its way out is no one to tell, or to measure.
		if (!(await activeAccount(ctx, to))) {
			return null;
		}
		const outcome = piece.state === "ready" ? "ready" : "failed";
		const off = await piecesPushOff(ctx, to);
		if (off) {
			await capturePiece(ctx, "piece_notice_sent", to, {
				outcome,
				suppressed: off,
			});
			return null;
		}
		const sent = await sendPushToProfile(ctx, {
			emotionalProfileId: to,
			notification: { ...notification, ...NUDGE_NOTIFICATION_SOUND },
		});
		await capturePiece(ctx, "piece_notice_sent", to, {
			outcome,
			...(sent === 0 && { suppressed: "no_device" as const }),
		});
		return null;
	},
	returns: v.null(),
});

/** Tells the maker, once the piece's own write has landed. */
export async function tellMaker(ctx: MutationCtx, pieceId: Id<"pieces">) {
	await ctx.scheduler.runAfter(0, internal.pieces.notice.push, { pieceId });
}

/** Ready, failed or refused: what the maker is told about, and sees once. */
const settled = (p: Doc<"pieces">) => p.state === "ready" || isCleared(p);

/** The maker's settled pieces they haven't seen since, newest first. */
async function unseenOf(ctx: QueryCtx, profileId: Id<"emotional_profiles">) {
	const pieces = await newestOf(ctx, profileId);
	return pieces.filter((p) => settled(p) && p.seenAt === undefined);
}

/**
 * The maker's pieces that became ready, failed or were refused since they
 * last opened Your pieces or the thread, newest first (#1005): the Make
 * tab's dot while there are any, and the in-app banner for one that
 * arrives. A ready one carries the title its push shows (`publicTitle`);
 * a failed or refused one, the credits it gave back.
 */
export const unseen = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const pieces = await unseenOf(ctx, profile._id);
		return pieces.map((p) =>
			p.state === "ready"
				? {
						_id: p._id,
						state: "ready" as const,
						title: publicTitle(p),
					}
				: { _id: p._id, released: p.price, state: "failed" as const }
		);
	},
	returns: v.array(
		v.union(
			v.object({
				_id: v.id("pieces"),
				state: v.literal("ready"),
				title: v.string(),
			}),
			v.object({
				_id: v.id("pieces"),
				released: v.number(),
				state: v.literal("failed"),
			})
		)
	),
});

/** Opening Your pieces or the thread: every settled piece is seen, and the dot goes. */
export const markSeen = mutation({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const now = Date.now();
		for (const piece of await unseenOf(ctx, profile._id)) {
			await ctx.db.patch("pieces", piece._id, { seenAt: now });
		}
		return null;
	},
	returns: v.null(),
});

/** The maker started playing their ready piece: it isn't New any more. Anyone else's is left alone. */
export const markPlayed = mutation({
	args: { pieceId: v.id("pieces") },
	handler: async (ctx, { pieceId }) => {
		const piece = await readyOwn(ctx, pieceId);
		if (piece && piece.playedAt === undefined) {
			await ctx.db.patch("pieces", pieceId, { playedAt: Date.now() });
		}
		return null;
	},
	returns: v.null(),
});
