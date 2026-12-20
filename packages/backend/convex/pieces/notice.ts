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
import { featurePushGate } from "../lib/notificationPrefs";
import { NUDGE_NOTIFICATION_SOUND } from "../lib/notificationSounds";
import { sendPushToProfile } from "../lib/pushNotifications";
import type { PieceNoticeType } from "../lib/shared";
import { capturePiece } from "./analytics";
import { isCleared, newestOf, readyOwn } from "./pieces";

const READY = "piece_ready" satisfies PieceNoticeType;
const FAILED = "piece_failed" satisfies PieceNoticeType;

const UNTITLED = "Your piece";

function publicTitle(piece: Doc<"pieces">): string {
	return piece.renamedTitle ?? (piece.songMetadata?.title?.trim() || UNTITLED);
}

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

export const push = internalMutation({
	args: { pieceId: v.id("pieces") },
	handler: async (ctx, { pieceId }) => {
		const piece = await ctx.db.get("pieces", pieceId);
		const notification = piece && pushFor(piece);
		if (!(piece && notification)) {
			return null;
		}
		const to = piece.emotionalProfileId;
		const gate = await featurePushGate(ctx, to, "pieces");
		if (!gate.open && gate.why === "account_inactive") {
			return null;
		}
		const outcome = piece.state === "ready" ? "ready" : "failed";
		if (!gate.open) {
			await capturePiece(ctx, "piece_notice_sent", to, {
				outcome,
				suppressed:
					gate.why === "notifications_off" ? "notifications_off" : "pieces_off",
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

export async function tellMaker(ctx: MutationCtx, pieceId: Id<"pieces">) {
	await ctx.scheduler.runAfter(0, internal.pieces.notice.push, { pieceId });
}

const settled = (p: Doc<"pieces">) => p.state === "ready" || isCleared(p);

async function unseenOf(ctx: QueryCtx, profileId: Id<"emotional_profiles">) {
	const pieces = await newestOf(ctx, profileId);
	return pieces.filter((p) => settled(p) && p.seenAt === undefined);
}

/**
 * The maker's pieces that became ready, failed or were refused since they
 * last opened Your pieces or the thread, newest first: the Make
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
