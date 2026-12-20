import { type Infer, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import {
	type LedgerHistory,
	type LedgerMovement,
	ledgerHistory,
	REASON,
} from "./credits";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const MOVEMENTS_PER_ENTRY = 3;
const MAX_MOVEMENTS = 1000;

const movementKind = v.union(
	v.literal("gift"),
	v.literal("goodwill"),
	v.literal("other"),
	v.literal("pack"),
	v.literal("packRefund"),
	v.literal("piece"),
	v.literal("plusEnded"),
	v.literal("plusStarted"),
	v.literal("refill"),
	v.literal("talk")
);
type MovementKind = Infer<typeof movementKind>;

const KIND_OF_REASON: Record<string, MovementKind> = {
	[REASON.gift]: "gift",
	[REASON.goodwill]: "goodwill",
	[REASON.monthly]: "refill",
	[REASON.pack]: "pack",
	[REASON.packRefunded]: "packRefund",
	[REASON.piece]: "piece",
	[REASON.plusEnded]: "plusEnded",
	[REASON.plusStarted]: "plusStarted",
	[REASON.shortPiece]: "piece",
	[REASON.talk]: "talk",
	[REASON.unusedTalk]: "talk",
	[REASON.weekly]: "refill",
};

const kindOf = (m: LedgerMovement) => KIND_OF_REASON[m.reason] ?? "other";

const HELD_KINDS = new Set<MovementKind>(["piece", "talk"]);

const groupOf = (m: LedgerMovement) =>
	HELD_KINDS.has(kindOf(m)) ? m.key.slice(0, m.key.lastIndexOf(":")) : m.id;

const PIECE_STEM = "piece:";

/** One activity entry, as `mine` and admin's credits view return it. */
export const activityEntry = v.object({
	at: v.number(),
	credits: v.number(),
	id: v.string(),
	kind: movementKind,
	pending: v.boolean(),
	/** A piece's entry (#997): the piece, while it exists, to link to. */
	pieceId: v.optional(v.id("pieces")),
});

export type ActivityEntry = Infer<typeof activityEntry>;
type SortableEntry = ActivityEntry & { createdAt: number };

async function emptyRefunds(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	limit: number
): Promise<SortableEntry[]> {
	const refunds = await ctx.db
		.query("credit_pack_refunds")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.order("desc")
		.take(limit);
	return refunds
		.filter((refund) => refund.takenBack === 0)
		.map((refund) => ({
			at: refund.refundedAt,
			createdAt: refund._creationTime,
			credits: 0,
			id: refund._id,
			kind: "packRefund",
			pending: false,
		}));
}

function entriesFrom(
	{ movements, since }: LedgerHistory,
	extra: SortableEntry[],
	limit: number,
	freeTalks: boolean
): ActivityEntry[] {
	const groups = new Map<string, LedgerMovement[]>();
	for (const m of movements) {
		const id = groupOf(m);
		const group = groups.get(id);
		if (group) {
			group.push(m);
		} else {
			groups.set(id, [m]);
		}
	}
	const entries = extra.filter((e) => since === null || e.at > since);
	for (const [id, group] of groups) {
		const start = group.reduce((a, b) => (b.createdAt < a.createdAt ? b : a));
		if (since !== null && start.at <= since) {
			continue;
		}
		const kind = kindOf(start);
		if (HELD_KINDS.has(kind) && !group.some((m) => m.isReserve)) {
			continue;
		}
		const credits = group.reduce((sum, m) => sum + m.credits, 0);
		const pending = group.some((m) => m.pending);
		if (kind === "talk" && credits === 0 && !(pending || freeTalks)) {
			continue;
		}
		if (kind === "piece" && credits === 0 && !pending) {
			continue;
		}
		entries.push({
			at: start.at,
			createdAt: start.createdAt,
			credits,
			id,
			kind,
			pending,
		});
	}
	return entries
		.sort((a, b) => b.createdAt - a.createdAt)
		.slice(0, limit)
		.map(({ createdAt: _, ...entry }) => entry);
}

async function withPieces(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	entries: ActivityEntry[]
): Promise<ActivityEntry[]> {
	return await Promise.all(
		entries.map(async (entry) => {
			const pieceId =
				entry.kind === "piece" && entry.id.startsWith(PIECE_STEM)
					? ctx.db.normalizeId("pieces", entry.id.slice(PIECE_STEM.length))
					: null;
			const piece = pieceId && (await ctx.db.get("pieces", pieceId));
			return piece?.emotionalProfileId === profileId
				? { ...entry, pieceId: piece._id }
				: entry;
		})
	);
}

export async function recentActivity(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	limit: number,
	{ freeTalks = false }: { freeTalks?: boolean } = {}
): Promise<ActivityEntry[]> {
	const wanted = Math.max(1, Math.min(MAX_LIMIT, Math.floor(limit)));
	const refunds = await emptyRefunds(ctx, profileId, wanted);
	let take = wanted * MOVEMENTS_PER_ENTRY;
	for (;;) {
		const history = await ledgerHistory(ctx, profileId, take);
		const entries = entriesFrom(history, refunds, wanted, freeTalks);
		if (
			entries.length >= wanted ||
			history.since === null ||
			take >= MAX_MOVEMENTS
		) {
			return await withPieces(ctx, profileId, entries);
		}
		take = Math.min(MAX_MOVEMENTS, take * 2);
	}
}

/**
 * `limit` defaults to 20 and is capped at 50. `credits` is signed: what the
 * entry added to or took from the balance (a pending talk: what it holds).
 * `at` is when it happened (a talk: when it started). `kind` may grow;
 * a client shows an unknown one with a neutral label.
 */
export const mine = query({
	args: { limit: v.optional(v.number()) },
	handler: async (ctx, { limit }) => {
		const { profile } = await requireAuth(ctx);
		const asked = Number.isFinite(limit)
			? Math.floor(limit ?? 0)
			: DEFAULT_LIMIT;
		return await recentActivity(ctx, profile._id, asked);
	},
	returns: v.array(activityEntry),
});
