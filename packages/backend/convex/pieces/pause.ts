/**
 * Make paused (#1003): by staff's switch, or by the monthly ceiling, for
 * everyone at once. While paused, a generate holds nothing and checks no
 * words; a piece already held, waiting or making, still finishes and is
 * charged as usual.
 *
 * The ceiling is in minutes of ElevenLabs music a UTC month: the requested
 * minutes of every piece charged this month plus every piece held. Make
 * pauses once fewer than 3 are left, which is the longest piece, so every
 * maker sees the whole length menu or the paused state, never some lengths
 * missing.
 */
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type MutationCtx, type QueryCtx, query } from "../_generated/server";
import { utcMonth } from "../credits/usage";
import { PIECE_LENGTHS_S } from "../lib/shared";

export const SECONDS_PER_MINUTE = 60;

/**
 * The ceiling until staff set one (config, #982, #988): under the ElevenLabs
 * plan's monthly minutes, so pieces never run into the plan's own cap.
 */
export const CEILING_MINUTES_DEFAULT = 1000;
/**
 * The ElevenLabs plan's music minutes a month, shown beside the ceiling as a
 * warning. Unconfirmed (#982): the startup grant reads as Scale (1,100) or
 * Business (4,800); the lower until someone checks the account.
 */
export const PLAN_MINUTES = 1100;
/** Fewer seconds left than the longest piece and Make pauses. */
const MIN_LEFT_S = Math.max(...PIECE_LENGTHS_S);

/** Why Make is paused, or null while makers can make. */
export type MakePause = "switch" | "ceiling" | null;

/** Staff's settings row for `key`, if an admin ever set it. */
export function settingRow(ctx: QueryCtx, key: "make" | "ceiling") {
	return ctx.db
		.query("piece_settings")
		.withIndex("by_key", (q) => q.eq("key", key))
		.unique();
}

/** Whether Make is on: staff's switch, on until an admin turns it off. */
export async function makeOn(ctx: QueryCtx) {
	const row = await settingRow(ctx, "make");
	return row?.key === "make" ? row.on : true;
}

/** The monthly ceiling in minutes: staff's, else the default. */
export async function ceilingMinutes(ctx: QueryCtx) {
	const row = await settingRow(ctx, "ceiling");
	return row?.key === "ceiling" ? row.minutes : CEILING_MINUTES_DEFAULT;
}

const monthRow = (ctx: QueryCtx, month: string) =>
	ctx.db
		.query("piece_months")
		.withIndex("by_month", (q) => q.eq("month", month))
		.unique();

/** Requested seconds of pieces charged or held in `now`'s UTC month. */
export async function monthSeconds(ctx: QueryCtx, now: number) {
	return (await monthRow(ctx, utcMonth(now)))?.seconds ?? 0;
}

/** Why Make is paused, from the switch, the ceiling and the month so far. */
export function pauseFrom(settings: {
	on: boolean;
	ceilingMinutes: number;
	monthSeconds: number;
}): MakePause {
	if (!settings.on) {
		return "switch";
	}
	const left =
		settings.ceilingMinutes * SECONDS_PER_MINUTE - settings.monthSeconds;
	return left < MIN_LEFT_S ? "ceiling" : null;
}

/** Why Make is paused right now, or null. */
export async function makePause(
	ctx: QueryCtx,
	now: number
): Promise<MakePause> {
	return pauseFrom({
		ceilingMinutes: await ceilingMinutes(ctx),
		monthSeconds: await monthSeconds(ctx, now),
		on: await makeOn(ctx),
	});
}

/** Adds `seconds` to the UTC month `piece` was asked for in. */
async function addSeconds(
	ctx: MutationCtx,
	piece: Pick<Doc<"pieces">, "requestedAt">,
	seconds: number
) {
	const month = utcMonth(piece.requestedAt);
	const row = await monthRow(ctx, month);
	if (row) {
		await ctx.db.patch("piece_months", row._id, {
			seconds: Math.max(0, row.seconds + seconds),
		});
	} else if (seconds > 0) {
		await ctx.db.insert("piece_months", { month, seconds });
	}
}

/** A piece just held: its requested minutes count toward the ceiling. */
export const countPiece = (
	ctx: MutationCtx,
	piece: Pick<Doc<"pieces">, "lengthS" | "requestedAt">
) => addSeconds(ctx, piece, piece.lengthS);

/**
 * A piece that failed or was refused gives its minutes back. Only once, from
 * waiting or making: a ready piece was charged and still counts.
 */
export async function giveBackPiece(ctx: MutationCtx, piece: Doc<"pieces">) {
	if (piece.state === "waiting" || piece.state === "making") {
		await addSeconds(ctx, piece, -piece.lengthS);
	}
}

/**
 * The app's "Make paused" state: one state whatever paused it. Nothing in
 * it is about the maker. `now` is the client's clock, which it moves on when
 * the UTC month turns: a query isn't re-run as time passes, so a ceiling
 * pause would otherwise outlive its month. Only for showing; generate checks
 * the server's clock on every tap.
 */
export const isPaused = query({
	args: { now: v.number() },
	handler: async (ctx, { now }) => (await makePause(ctx, now)) !== null,
	returns: v.boolean(),
});
