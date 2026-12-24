import {
	paginationOptsValidator,
	paginationResultValidator,
} from "convex/server";
import { type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { statsOf } from "../kits/stats";
import {
	crisisFlagFields,
	shelfStateValidator,
	takedownReasonValidator,
	watchKindValidator,
} from "../kits/validators";
import { adminQuery } from "../lib/adminAuth";
import { weekStartUtc } from "../lib/cohortCard";
import { serverNow } from "../lib/queryClock";
import { staffLiveVersion } from "./kits";
import { staffItemNamed } from "./kitView";
import { type AdminCtx, isMaker } from "./ownKit";

/**
 * Admin's Watch screen (#1255, #1228): what's flagged for the team to look at
 * (`../kits/watch.ts`), a kind at a time. It only reads: nothing here, and nothing
 * that writes a flag, turns off or hides anything.
 *
 * A crisis row leads to nobody. It has no id of its own, no person, session,
 * check-in or escalation, its time between is a band and its date a week: an exact
 * one, set beside an escalation's time, would say when they were offered the item,
 * which PostHog keeps against their profile. So `returns` below is an allow-list;
 * don't widen a crisis row. Nor does it show before its week has ended, or in an
 * order that tells: the day it came, or its `cases` rose, would narrow it down as
 * well. Someone in crisis is answered at once by the escalation, never from here.
 */

const kitFields = { kitId: v.id("kits"), name: v.string() };
/** As staff may read it; unset when they may not. */
const itemField = { item: v.optional(v.string()) };
const { itemKey: _itemKey, ...crisisSaid } = crisisFlagFields;

const watchRowValidator = v.union(
	v.object({
		...kitFields,
		at: v.number(),
		kind: v.literal("banned"),
		reason: takedownReasonValidator,
		shelf: shelfStateValidator,
	}),
	v.object({
		...kitFields,
		...itemField,
		...crisisSaid,
		kind: v.literal("crisis"),
		/** The Monday of the week it was flagged in, UTC. */
		week: v.number(),
	}),
	v.object({
		...kitFields,
		...itemField,
		/** When the last of enough people said so, UTC. */
		day: v.number(),
		kind: v.literal("heavier"),
		/** By now. */
		people: v.number(),
		shelf: shelfStateValidator,
	}),
	v.object({
		...kitFields,
		at: v.number(),
		caseId: v.id("kit_report_cases"),
		kind: v.literal("report"),
		shelf: shelfStateValidator,
	})
);
type WatchRow = Infer<typeof watchRowValidator>;

async function rowOf(
	ctx: AdminCtx,
	flag: Doc<"kit_watch_flags">
): Promise<WatchRow | null> {
	const kit = await ctx.db.get("kits", flag.kitId);
	const version = kit && (await staffLiveVersion(ctx, kit));
	if (!(kit && version)) {
		return null;
	}
	const { shelf } = kit;
	const about = { kitId: kit._id, name: version.name };
	if (flag.kind === "banned") {
		const { at, kind, reason } = flag;
		return { ...about, at, kind, reason, shelf };
	}
	if (flag.kind === "report") {
		const { at, caseId, kind } = flag;
		return { ...about, at, caseId, kind, shelf };
	}
	const item = await staffItemNamed(ctx, kit, flag.itemKey);
	const named = { ...about, ...(item ? { item } : {}) };
	if (flag.kind === "heavier") {
		const stats = await statsOf(ctx, kit._id);
		const felt = stats?.heavierItems.find((i) => i.itemKey === flag.itemKey);
		return {
			...named,
			day: flag.at,
			kind: flag.kind,
			people: felt?.people ?? 0,
			shelf,
		};
	}
	// Someone on the team may know who has a kit they made.
	if (await isMaker(ctx, kit.makerUserId)) {
		return null;
	}
	const { cases, crisisFirst, gap, kind, moment } = flag;
	return { ...named, cases, crisisFirst, gap, kind, moment, week: flag.at };
}

/**
 * One kind of flag, newest first, a page at a time; crises only of weeks that have
 * ended (UTC). A page may hold fewer than asked for.
 */
export const list = adminQuery({
	args: {
		kind: watchKindValidator,
		/** Runs it again once a week may have ended; the server's clock says if it has. */
		now: v.number(),
		paginationOpts: paginationOptsValidator,
	},
	handler: async (ctx, { kind, paginationOpts }) => {
		const flags = await ctx.db
			.query("kit_watch_flags")
			.withIndex("by_kind_and_at_and_said", (q) => {
				const ofKind = q.eq("kind", kind);
				// In the range, not after it: a page would say it had left some out.
				return kind === "crisis"
					? ofKind.lt("at", weekStartUtc(serverNow()))
					: ofKind;
			})
			.order("desc")
			.paginate(paginationOpts);
		const page: WatchRow[] = [];
		for (const flag of flags.page) {
			const row = await rowOf(ctx, flag);
			if (row) {
				page.push(row);
			}
		}
		return { ...flags, page };
	},
	returns: paginationResultValidator(watchRowValidator),
});
