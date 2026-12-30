import {
	type PaginationResult,
	paginationResultValidator,
} from "convex/server";
import { type Infer, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import {
	type ActionCtx,
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
} from "../../_generated/server";
import { liveChatsOf } from "../../xolacers/ban";
import {
	dropText,
	holdTextUntil,
	removedTextById,
	textDueBy,
} from "../core/removedText";
import { chatLive } from "../live";
import { KEPT_MS } from "./closing";
import { heldFor } from "./hold";
import { dropLeftBehind } from "./restrictions";

/**
 * The daily sweep (ADR 0016, `docs/plan/chat-v1.md` §5.6). It deletes removed words 30 days on,
 * unless their author has a report open or a restriction (`hold.ts`), what a report keeps of the
 * chat 30 days after it was closed, staff's notes a year after, the rows of who read the evidence
 * after a year, what stopped someone once their account is deleted and nothing they said is held,
 * and what a banned one signed in with a year from the ban (`banRecord.ts`). It also ends what a ban should have. Each part runs by itself, a page at a time, and what
 * fails is passed over until the next day. It never logs what it deletes.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const YEAR_MS = 365 * DAY_MS;
/**
 * Held words are looked at this long before they are due, so that what a report or a restriction
 * holds doesn't lapse in between: not with a run that is late, nor with one that never came. Where
 * the first report of someone is made in the hours after their words came due, before the next run,
 * its copy of the chat is without them. That run then holds them on.
 */
const AHEAD_MS = 3 * DAY_MS;
/** While nobody knows how long a hold is, it goes on this far, and is looked at again before. */
const AGAIN_MS = 5 * DAY_MS;
/** Held words, at up to 100,000 bytes each, twice that with what goes with them. */
const PAGE = 20;
/** Snapshots, each up to a megabyte. A transaction reads 16. */
const COPIES = 6;
const NOTES = 100;
const VIEWS = 100;
const RESTRICTIONS = 100;
/** Before an action goes on in another, well inside the 10 minutes it has. */
const PAGES = 50;

/** One part's place: the page it is on, and the day it began, by which all of it is due. */
const placeArgs = {
	cursor: v.optional(v.union(v.null(), v.string())),
	now: v.optional(v.number()),
};
interface Place {
	cursor: string | null;
	now: number;
}

export const run = internalMutation({
	args: {},
	handler: async (ctx) => {
		const { retention } = internal.chat.moderation;
		await ctx.scheduler.runAfter(0, retention.words, {});
		await ctx.scheduler.runAfter(0, retention.reports, {});
		await ctx.scheduler.runAfter(0, retention.copies, {});
		await ctx.scheduler.runAfter(0, retention.views, {});
		await ctx.scheduler.runAfter(0, retention.restrictions, {});
		await ctx.scheduler.runAfter(
			0,
			internal.chat.moderation.banRecord.dropOver,
			{}
		);
		if (chatLive()) {
			await ctx.scheduler.runAfter(0, retention.bans, {});
		}
		return null;
	},
	returns: v.null(),
});

/** Clears these, and says whether it could. */
const cleared = async <One>(
	clear: (some: One[]) => Promise<unknown>,
	some: One[]
): Promise<boolean> => {
	try {
		await clear(some);
		return true;
	} catch {
		// Convex has logged it. The error is not for here: it may hold what it was about.
		return false;
	}
};

/**
 * Clears all that is due, page after page. A page that fails is gone through one by one, and only
 * what fails by itself is left. Returns where to go on from, or null at the end.
 */
async function walk<One>(
	{ cursor = null, now = Date.now() }: Partial<Place>,
	what: string,
	{
		clear,
		page,
	}: {
		clear: (some: One[], now: number) => Promise<unknown>;
		page: (place: Place) => Promise<PaginationResult<One>>;
	}
): Promise<Place | null> {
	let at: Place | null = { cursor, now };
	let left = 0;
	for (let pages = 0; at && pages < PAGES; pages += 1) {
		const due = await page(at);
		const clearAll = (some: One[]) => clear(some, now);
		if (due.page.length > 0 && !(await cleared(clearAll, due.page))) {
			for (const one of due.page) {
				left += (await cleared(clearAll, [one])) ? 0 : 1;
			}
		}
		at = due.isDone ? null : { cursor: due.continueCursor, now };
	}
	if (left > 0) {
		console.error(`Chat retention: ${left} left of ${what}`);
	}
	return at;
}

export const words = internalAction({
	args: placeArgs,
	handler: async (ctx, place) => {
		const { retention } = internal.chat.moderation;
		const next = await walk<Id<"chat_removed_text">>(place, "removed words", {
			clear: (ids, now) => ctx.runMutation(retention.clearWords, { ids, now }),
			page: (at) => ctx.runQuery(retention.wordsDue, at),
		});
		if (next) {
			await ctx.scheduler.runAfter(0, retention.words, next);
		}
		return null;
	},
	returns: v.null(),
});

const dueArgs = { cursor: v.union(v.null(), v.string()), now: v.number() };

export const wordsDue = internalQuery({
	args: dueArgs,
	handler: (ctx, { cursor, now }) =>
		textDueBy(ctx, now + AHEAD_MS, { cursor, numItems: PAGE }),
	returns: paginationResultValidator(v.id("chat_removed_text")),
});

export const clearWords = internalMutation({
	args: { ids: v.array(v.id("chat_removed_text")), now: v.number() },
	handler: async (ctx, { ids, now }) => {
		const holds = new Map<string, number | "running">();
		for (const id of ids) {
			const held = await removedTextById(ctx, id);
			// One that went with a newer one of its message.
			if (!held) {
				continue;
			}
			const { authorProfileId: author } = held;
			let until: number | "running" = 0;
			if (author) {
				until = holds.get(author) ?? (await heldFor(ctx, author, now));
				holds.set(author, until);
			}
			if (until === "running") {
				await holdTextUntil(ctx, held, now + AGAIN_MS);
			} else if (Math.max(until, held.purgeAfter) > now) {
				await holdTextUntil(ctx, held, until);
			} else {
				await dropText(ctx, held);
			}
		}
		return null;
	},
	returns: v.null(),
});

type ReportId = Id<"moderation_reports">;

/** Clears each report by itself, as often as it takes. */
const clearReports =
	(ctx: ActionCtx) =>
	async (ids: ReportId[], now: number): Promise<void> => {
		for (const reportId of ids) {
			let more = true;
			while (more) {
				more = await ctx.runMutation(
					internal.chat.moderation.retention.clearReport,
					{ now, reportId }
				);
			}
		}
	};

export const reports = internalAction({
	args: placeArgs,
	handler: async (ctx, place) => {
		const { retention } = internal.chat.moderation;
		const next = await walk<ReportId>(place, "closed reports", {
			clear: clearReports(ctx),
			page: (at) => ctx.runQuery(retention.reportsDue, at),
		});
		if (next) {
			await ctx.scheduler.runAfter(0, retention.reports, next);
		}
		return null;
	},
	returns: v.null(),
});

export const reportsDue = internalQuery({
	args: dueArgs,
	handler: async (ctx, { cursor, now }) => {
		const due = await ctx.db
			.query("moderation_reports")
			.withIndex("by_purgeAfter", (q) =>
				q.gt("purgeAfter", 0).lte("purgeAfter", now)
			)
			.paginate({ cursor, numItems: PAGE });
		return { ...due, page: due.page.map(({ _id }) => _id) };
	},
	returns: paginationResultValidator(v.id("moderation_reports")),
});

/** What is due of reports that were closed before they said when. */
export const copies = internalAction({
	args: placeArgs,
	handler: async (ctx, place) => {
		const { retention } = internal.chat.moderation;
		const next = await walk<ReportId>(place, "report copies", {
			clear: clearReports(ctx),
			page: (at) => ctx.runQuery(retention.copiesDue, at),
		});
		if (next) {
			await ctx.scheduler.runAfter(0, retention.copies, next);
		}
		return null;
	},
	returns: v.null(),
});

export const copiesDue = internalQuery({
	args: dueArgs,
	handler: async (ctx, { cursor, now }) => {
		const due = await ctx.db
			.query("moderation_snapshots")
			.withIndex("by_purgeAfter", (q) =>
				q.gt("purgeAfter", 0).lte("purgeAfter", now)
			)
			.paginate({ cursor, numItems: COPIES });
		const ids = new Set(due.page.map(({ reportId }) => reportId));
		return { ...due, page: [...ids] };
	},
	returns: paginationResultValidator(v.id("moderation_reports")),
});

/** Some of a closed report's copies of the chat, and which words the check's showed. */
async function dropCopies(
	ctx: MutationCtx,
	{ _id: reportId, heardIn = [], source }: Doc<"moderation_reports">
): Promise<boolean> {
	const some = await ctx.db
		.query("moderation_snapshots")
		.withIndex("by_report_and_edit", (q) => q.eq("reportId", reportId))
		.take(COPIES);
	for (const { _id } of some) {
		await ctx.db.delete("moderation_snapshots", _id);
	}
	if (source === "classifier" && some.length > 0) {
		const heard = some.map(({ editId = null }) => editId);
		await ctx.db.patch("moderation_reports", reportId, {
			heardIn: [...new Set([...heardIn, ...heard])],
		});
	}
	return some.length === COPIES;
}

async function dropNotes(
	ctx: MutationCtx,
	reportId: ReportId
): Promise<boolean> {
	const some = await ctx.db
		.query("moderation_notes")
		.withIndex("by_report_and_at", (q) => q.eq("reportId", reportId))
		.take(NOTES);
	for (const { _id } of some) {
		await ctx.db.delete("moderation_notes", _id);
	}
	return some.length === NOTES;
}

/** Deletes what is due of one report, or some of it. True while more is. */
export const clearReport = internalMutation({
	args: { now: v.number(), reportId: v.id("moderation_reports") },
	handler: async (ctx, { now, reportId }) => {
		const report = await ctx.db.get("moderation_reports", reportId);
		if (report?.resolvedAt === undefined || report.resolvedAt + KEPT_MS > now) {
			return false;
		}
		if (await dropCopies(ctx, report)) {
			return true;
		}
		const notesGo = report.resolvedAt + YEAR_MS;
		if (notesGo <= now && (await dropNotes(ctx, reportId))) {
			return true;
		}
		await ctx.db.patch("moderation_reports", reportId, {
			otherText: undefined,
			purgeAfter: notesGo > now ? notesGo : undefined,
		});
		return false;
	},
	returns: v.boolean(),
});

/** Who read a report's evidence, and when. What staff decided stays. */
export const views = internalMutation({
	args: {},
	handler: async (ctx) => {
		const old = await ctx.db
			.query("admin_audit_log")
			.withIndex("by_action_at", (q) =>
				q.eq("action", "chat_evidence_viewed").lt("at", Date.now() - YEAR_MS)
			)
			.take(VIEWS);
		for (const { _id } of old) {
			await ctx.db.delete("admin_audit_log", _id);
		}
		if (old.length === VIEWS) {
			await ctx.scheduler.runAfter(
				0,
				internal.chat.moderation.retention.views,
				{}
			);
		}
		return null;
	},
	returns: v.null(),
});

/** What stopped people whose accounts have been deleted since. */
export const restrictions = internalMutation({
	args: placeArgs,
	handler: async (ctx, { cursor = null, now = Date.now() }) => {
		const due = await ctx.db
			.query("moderation_restrictions")
			.withIndex("by_accountDeletedAt", (q) =>
				q.gt("accountDeletedAt", 0).lte("accountDeletedAt", now - KEPT_MS)
			)
			.paginate({ cursor, numItems: RESTRICTIONS });
		await dropLeftBehind(ctx, due.page);
		if (!due.isDone) {
			await ctx.scheduler.runAfter(
				0,
				internal.chat.moderation.retention.restrictions,
				{ cursor: due.continueCursor, now }
			);
		}
		return null;
	},
	returns: v.null(),
});

const leftOpen = v.object({
	chatId: v.id("xolacer_conversations"),
	profileId: v.id("emotional_profiles"),
});
type LeftOpen = Infer<typeof leftOpen>;

/**
 * Ends what each ban in force left open, each chat by itself: the run that should have can have
 * failed for good, over one of them.
 */
export const bans = internalAction({
	args: placeArgs,
	handler: async (ctx, place) => {
		const { retention } = internal.chat.moderation;
		const next = await walk<LeftOpen>(place, "bans", {
			clear: async (chats) => {
				for (const chat of chats) {
					await ctx.runMutation(internal.xolacers.ban.endOneForBan, chat);
				}
			},
			page: (at) => ctx.runQuery(retention.leftOpenByBans, at),
		});
		if (next) {
			await ctx.scheduler.runAfter(0, retention.bans, next);
		}
		return null;
	},
	returns: v.null(),
});

/** Chats of one person at a time. Any more go the next day. */
const CHATS = 200;

/** The chats that aren't over of some of those banned. Almost always none. */
export const leftOpenByBans = internalQuery({
	args: dueArgs,
	handler: async (ctx, { cursor, now }) => {
		const rows = await ctx.db
			.query("moderation_restrictions")
			.withIndex("by_liftedAt_and_endsAt", (q) =>
				q.eq("liftedAt", undefined).gt("endsAt", now)
			)
			.paginate({ cursor, numItems: PAGE });
		const page: LeftOpen[] = [];
		for (const { kind, profileId } of rows.page) {
			if (kind !== "ban") {
				continue;
			}
			for (const { _id } of await liveChatsOf(ctx, profileId, CHATS)) {
				page.push({ chatId: _id, profileId });
			}
		}
		return { ...rows, page };
	},
	returns: paginationResultValidator(leftOpen),
});
