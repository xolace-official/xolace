import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type MutationCtx, type QueryCtx, query } from "../_generated/server";
import { utcMonth } from "../credits/usage";
import { PIECE_LENGTHS_S } from "../lib/shared";

export const SECONDS_PER_MINUTE = 60;

export const CEILING_MINUTES_DEFAULT = 1000;
export const PLAN_MINUTES = 1100;
const MIN_LEFT_S = Math.max(...PIECE_LENGTHS_S);

export type MakePause = "switch" | "ceiling" | null;

export function settingRow(ctx: QueryCtx, key: "make" | "ceiling") {
	return ctx.db
		.query("piece_settings")
		.withIndex("by_key", (q) => q.eq("key", key))
		.unique();
}

export async function makeOn(ctx: QueryCtx) {
	const row = await settingRow(ctx, "make");
	return row?.key === "make" ? row.on : true;
}

export async function ceilingMinutes(ctx: QueryCtx) {
	const row = await settingRow(ctx, "ceiling");
	return row?.key === "ceiling" ? row.minutes : CEILING_MINUTES_DEFAULT;
}

const monthRow = (ctx: QueryCtx, month: string) =>
	ctx.db
		.query("piece_months")
		.withIndex("by_month", (q) => q.eq("month", month))
		.unique();

export async function monthSeconds(ctx: QueryCtx, now: number) {
	return (await monthRow(ctx, utcMonth(now)))?.seconds ?? 0;
}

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

export const countPiece = (
	ctx: MutationCtx,
	piece: Pick<Doc<"pieces">, "lengthS" | "requestedAt">
) => addSeconds(ctx, piece, piece.lengthS);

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
