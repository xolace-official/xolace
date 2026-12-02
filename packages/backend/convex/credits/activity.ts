/**
 * The signed-in user's recent credit activity (#970), for "Plus & credits":
 * each talk, pack, refund, monthly refill, Plus change and goodwill grant,
 * newest first, across both buckets. Only the caller's own ledger.
 *
 * A talk is one entry however it moved: its hold, the unused part given
 * back and a release are summed (in both buckets) into what it cost. Until
 * it settles it reads as `pending`, with what it holds. A settled talk that
 * cost nothing (a call under the minimum) is left out for the user; admin's
 * credits view keeps it.
 */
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
/**
 * Movements first read per bucket for each entry asked for: a talk is at
 * most two movements in each bucket, so three per entry usually leaves
 * room. Calls under the minimum (two movements each, then left out) can
 * use it up, so the read doubles until it holds enough, up to this many.
 */
const MOVEMENTS_PER_ENTRY = 3;
const MAX_MOVEMENTS = 1000;

/**
 * What a ledger movement was, named for the user: the validator `mine`
 * returns. Add a kind here and in `KIND_OF_REASON`; clients show one they
 * don't know as an adjustment.
 */
const movementKind = v.union(
	v.literal("goodwill"),
	v.literal("other"),
	v.literal("pack"),
	v.literal("packRefund"),
	v.literal("plusEnded"),
	v.literal("plusStarted"),
	v.literal("refill"),
	v.literal("talk")
);
type MovementKind = Infer<typeof movementKind>;

const KIND_OF_REASON: Record<string, MovementKind> = {
	[REASON.goodwill]: "goodwill",
	[REASON.monthly]: "refill",
	[REASON.pack]: "pack",
	[REASON.packRefunded]: "packRefund",
	[REASON.plusEnded]: "plusEnded",
	[REASON.plusStarted]: "plusStarted",
	[REASON.talk]: "talk",
	[REASON.unusedTalk]: "talk",
	[REASON.weekly]: "refill",
};

const kindOf = (m: LedgerMovement) => KIND_OF_REASON[m.reason] ?? "other";

/**
 * What joins a talk's hold, give-back and release, in both buckets: their
 * shared key stem (`talk:<session>[:<opening>]`), the key without its last
 * step (`:reserve`, `:refund`, `:release`). Any other movement is its own
 * group.
 */
const groupOf = (m: LedgerMovement) =>
	kindOf(m) === "talk" ? m.key.slice(0, m.key.lastIndexOf(":")) : m.id;

/** One activity entry, as `mine` and admin's credits view return it. */
export const activityEntry = v.object({
	at: v.number(),
	credits: v.number(),
	id: v.string(),
	kind: movementKind,
	pending: v.boolean(),
});

export type ActivityEntry = Infer<typeof activityEntry>;

/**
 * Groups movements into entries, newest first, at most `limit`. Only what
 * happened after `since` counts: before it one bucket wasn't read, so an
 * older entry could show in place of a newer one that wasn't, or a talk
 * as part of what it moved. A talk without its hold is dropped too, and
 * a settled talk that cost nothing unless `freeTalks` keeps it.
 */
function entriesFrom(
	{ movements, since }: LedgerHistory,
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
	const entries: (ActivityEntry & { createdAt: number })[] = [];
	for (const [id, group] of groups) {
		// The group's earliest movement: a talk is when it started.
		const start = group.reduce((a, b) => (b.createdAt < a.createdAt ? b : a));
		if (since !== null && start.at <= since) {
			continue;
		}
		const kind = kindOf(start);
		if (kind === "talk" && !group.some((m) => m.isReserve)) {
			continue;
		}
		const credits = group.reduce((sum, m) => sum + m.credits, 0);
		const pending = group.some((m) => m.pending);
		if (kind === "talk" && credits === 0 && !(pending || freeTalks)) {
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

/**
 * A profile's latest `limit` entries (1–50), newest first: reads more of
 * the ledger until it has them or the ledger ends. Read-only. Admin's
 * credits view (#971) asks for `freeTalks`: the user's entries plus the
 * settled talks that cost nothing (0 credits), which the user doesn't see.
 */
export async function recentActivity(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	limit: number,
	{ freeTalks = false }: { freeTalks?: boolean } = {}
): Promise<ActivityEntry[]> {
	const wanted = Math.max(1, Math.min(MAX_LIMIT, Math.floor(limit)));
	let take = wanted * MOVEMENTS_PER_ENTRY;
	for (;;) {
		const history = await ledgerHistory(ctx, profileId, take);
		const entries = entriesFrom(history, wanted, freeTalks);
		if (
			entries.length >= wanted ||
			history.since === null ||
			take >= MAX_MOVEMENTS
		) {
			return entries;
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
