import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { weekStartUtc } from "../lib/cohortCard";
import {
	KIT_TAKEDOWN_REASONS,
	KIT_WATCH,
	type KitWhyReason,
} from "../lib/shared";

/**
 * What admin's Watch flags (#1255, #1198): an item people felt worse after, banned
 * content found on the shelf, an upheld report of a shelf kit and, from a daily
 * sweep (`./watchCrises.ts`), a crisis near a stress experiment. The team decides
 * what to do: nothing reads a flag but Watch, and none hides or stops anything.
 */

const DAY_MS = 86_400_000;

/** One more person felt worse after an item: flagged as they become enough. */
export async function flagHeavier(
	ctx: MutationCtx,
	kitId: Id<"kits">,
	itemKey: string,
	people: number
): Promise<void> {
	if (people !== KIT_WATCH.heavierPeople) {
		return;
	}
	const now = Date.now();
	await ctx.db.insert("kit_watch_flags", {
		at: now - (now % DAY_MS),
		itemKey,
		kind: "heavier",
		kitId,
	});
}

/** Once a kit or an item of it is taken down, how many felt worse is gone too (`./stats.ts`). */
export async function dropHeavierFlags(
	ctx: MutationCtx,
	kitId: Id<"kits">,
	itemKey?: string
): Promise<void> {
	for await (const flag of ctx.db
		.query("kit_watch_flags")
		.withIndex("by_kitId_and_kind_and_at", (q) =>
			q.eq("kitId", kitId).eq("kind", "heavier")
		)) {
		if (
			flag.kind === "heavier" &&
			(itemKey === undefined || flag.itemKey === itemKey)
		) {
			await ctx.db.delete("kit_watch_flags", flag._id);
		}
	}
}

type BannedReason = Extract<
	Doc<"kit_watch_flags">,
	{ kind: "banned" }
>["reason"];

const isBanned = (reason: KitWhyReason | undefined): reason is BannedReason =>
	reason !== undefined && reason in KIT_TAKEDOWN_REASONS;

/**
 * An admin took a kit off the shelf, or found it rightly taken off, for what's
 * banned for everyone (`docs/support-kits/review-rules.md`). Whatever they decide
 * about it after, from `since` on, is the same find.
 */
export async function flagBanned(
	ctx: MutationCtx,
	kitId: Id<"kits">,
	reason: KitWhyReason | undefined,
	since: number
): Promise<void> {
	if (!isBanned(reason)) {
		return;
	}
	const found = await ctx.db
		.query("kit_watch_flags")
		.withIndex("by_kitId_and_kind_and_at", (q) =>
			q.eq("kitId", kitId).eq("kind", "banned").gte("at", since)
		)
		.first();
	if (found) {
		await ctx.db.patch("kit_watch_flags", found._id, { reason });
	} else {
		await ctx.db.insert("kit_watch_flags", {
			at: Date.now(),
			kind: "banned",
			kitId,
			reason,
		});
	}
}

/** An admin upheld a report of a kit that was on the shelf, or that one had taken off it. */
export async function flagReport(
	ctx: MutationCtx,
	{ _id: caseId, kitId }: Doc<"kit_report_cases">
): Promise<void> {
	await ctx.db.insert("kit_watch_flags", {
		at: Date.now(),
		caseId,
		kind: "report",
		kitId,
	});
}

/** The kit's own row is going: nothing is left to flag. */
export async function dropFlags(
	ctx: MutationCtx,
	kitId: Id<"kits">
): Promise<void> {
	for await (const flag of ctx.db
		.query("kit_watch_flags")
		.withIndex("by_kitId_and_kind_and_at", (q) => q.eq("kitId", kitId))) {
		await ctx.db.delete("kit_watch_flags", flag._id);
	}
}

type CrisisFlag = Extract<Doc<"kit_watch_flags">, { kind: "crisis" }>;
export type SaidOfCrisis = Pick<
	CrisisFlag,
	"crisisFirst" | "gap" | "itemKey" | "moment"
>;

/**
 * One more crisis near an offer: on the week's row that says the same, or a new one.
 * Always this week's, so a week that has ended, and is shown, never changes.
 */
export async function flagCrisis(
	ctx: MutationCtx,
	kitId: Id<"kits">,
	said: SaidOfCrisis
): Promise<void> {
	const at = weekStartUtc(Date.now());
	for await (const flag of ctx.db
		.query("kit_watch_flags")
		.withIndex("by_kitId_and_kind_and_at", (q) =>
			q.eq("kitId", kitId).eq("kind", "crisis").eq("at", at)
		)) {
		if (
			flag.kind === "crisis" &&
			flag.crisisFirst === said.crisisFirst &&
			flag.gap === said.gap &&
			flag.itemKey === said.itemKey &&
			flag.moment === said.moment
		) {
			await ctx.db.patch("kit_watch_flags", flag._id, {
				cases: flag.cases + 1,
			});
			return;
		}
	}
	await ctx.db.insert("kit_watch_flags", {
		...said,
		at,
		cases: 1,
		kind: "crisis",
		kitId,
	});
}
