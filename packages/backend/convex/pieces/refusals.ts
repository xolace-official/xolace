import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { PieceRefusalKind } from "./validators";

export const utcDayOf = (now: number) =>
	new Date(now).toISOString().slice(0, 10);

export async function countRefusal(
	ctx: MutationCtx,
	kind: PieceRefusalKind,
	now: number
): Promise<void> {
	const day = utcDayOf(now);
	const row = await ctx.db
		.query("piece_refusal_days")
		.withIndex("by_day_and_kind", (q) => q.eq("day", day).eq("kind", kind))
		.unique();
	if (row) {
		await ctx.db.patch("piece_refusal_days", row._id, { count: row.count + 1 });
	} else {
		await ctx.db.insert("piece_refusal_days", { count: 1, day, kind });
	}
}

const REFUSAL_KINDS: PieceRefusalKind[] = [
	"crisis",
	"content",
	"names",
	"harmful",
	"unavailable",
];

export async function refusalsByDay(
	ctx: QueryCtx,
	days: string[]
): Promise<({ day: string } & Record<PieceRefusalKind, number>)[]> {
	const oldest = days.at(-1);
	if (oldest === undefined) {
		return [];
	}
	const rows = await ctx.db
		.query("piece_refusal_days")
		.withIndex("by_day_and_kind", (q) => q.gte("day", oldest))
		.take(days.length * REFUSAL_KINDS.length);
	return days.map((day) => {
		const counts = {
			content: 0,
			crisis: 0,
			harmful: 0,
			names: 0,
			unavailable: 0,
		};
		for (const row of rows) {
			if (row.day === day) {
				counts[row.kind] += row.count;
			}
		}
		return { day, ...counts };
	});
}

export async function refusalsOn(
	ctx: QueryCtx,
	day: string
): Promise<Partial<Record<PieceRefusalKind, number>>> {
	const rows = await ctx.db
		.query("piece_refusal_days")
		.withIndex("by_day_and_kind", (q) => q.eq("day", day))
		.collect();
	return Object.fromEntries(rows.map((r) => [r.kind, r.count]));
}
