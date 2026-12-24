import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { KIT_REPORT, KIT_SERIOUS_REPORT_REASONS } from "../lib/shared";
import { delistKit, fromShelf } from "./delist";
import { drainKitHides } from "./hides";
import { noteLookedAt } from "./notices";
import type { ReportReason } from "./validators";

/**
 * Reports of a kit (#1247, #1193): gathered into one open case per kit, which an
 * admin decides. A serious one delists the kit before anyone has looked and
 * tells the team by email. Nothing here reaches PostHog.
 */

const BATCH = 50;

const SERIOUS: ReadonlySet<ReportReason> = new Set(KIT_SERIOUS_REPORT_REASONS);

export const openCaseOf = (ctx: QueryCtx, kitId: Id<"kits">) =>
	ctx.db
		.query("kit_report_cases")
		.withIndex("by_kitId_and_state", (q) =>
			q.eq("kitId", kitId).eq("state", "open")
		)
		.unique();

/** The case a report joins, opened by the first. */
async function caseFor(
	ctx: MutationCtx,
	kit: Doc<"kits">,
	now: number
): Promise<Doc<"kit_report_cases">> {
	const kitId = kit._id;
	const open = await openCaseOf(ctx, kitId);
	if (open) {
		return open;
	}
	const id = await ctx.db.insert("kit_report_cases", {
		dueAt: now + KIT_REPORT.dueMs,
		kitId,
		...((await fromShelf(ctx, kit)) ? { onShelf: true as const } : {}),
		openedAt: now,
		serious: false,
		state: "open",
	});
	const opened = await ctx.db.get("kit_report_cases", id);
	if (!opened) {
		throw new Error("The case just opened is gone");
	}
	return opened;
}

export type NewReport = Pick<
	Doc<"kit_reports">,
	"email" | "note" | "reason" | "reporterId" | "spam" | "surface" | "versionId"
>;

/**
 * Keeps a report. Someone who reports a kit again while its case is open changes
 * the one they sent, so a case counts people; a serious reason stays.
 */
export async function fileReport(
	ctx: MutationCtx,
	kit: Doc<"kits">,
	report: NewReport
): Promise<void> {
	const now = Date.now();
	const { _id: caseId, dueAt, serious } = await caseFor(ctx, kit, now);
	const before =
		report.reporterId &&
		(await ctx.db
			.query("kit_reports")
			.withIndex("by_reporterId_and_caseId", (q) =>
				q.eq("reporterId", report.reporterId).eq("caseId", caseId)
			)
			.first());
	const isSerious = SERIOUS.has(report.reason);
	if (!before) {
		await ctx.db.insert("kit_reports", { ...report, caseId, createdAt: now });
	} else if (isSerious || !SERIOUS.has(before.reason)) {
		await ctx.db.patch("kit_reports", before._id, {
			reason: report.reason,
			spam: report.spam,
			surface: report.surface,
			versionId: report.versionId,
		});
	}
	if (!isSerious) {
		return;
	}
	if (!serious) {
		await ctx.db.patch("kit_report_cases", caseId, {
			dueAt: Math.min(dueAt, now + KIT_REPORT.seriousDueMs),
			serious: true,
		});
		// Once a case: more of the same doesn't fill the inbox.
		await ctx.scheduler.runAfter(0, internal.kits.reportAlert.send, {
			caseId,
			reason: report.reason,
			surface: report.surface,
		});
	}
	await delistKit(ctx, kit);
}

/** Decides a case; whoever sent a report hears that someone looked. */
export async function closeCase(
	ctx: MutationCtx,
	{ _id: caseId }: Doc<"kit_report_cases">,
	state: "dismissed" | "upheld",
	decidedBy: string
): Promise<void> {
	await ctx.db.patch("kit_report_cases", caseId, {
		decidedAt: Date.now(),
		decidedBy,
		state,
	});
	await finishBatch(ctx, caseId);
}

/**
 * Each report's sender is told, once. What a web visitor wrote goes with their
 * email: nobody signed in, so no account deletion would ever take it.
 */
async function finishBatch(
	ctx: MutationCtx,
	caseId: Id<"kit_report_cases">
): Promise<void> {
	const decided = await ctx.db.get("kit_report_cases", caseId);
	const reports = await ctx.db
		.query("kit_reports")
		.withIndex("by_caseId_and_handledAt", (q) =>
			q.eq("caseId", caseId).eq("handledAt", undefined)
		)
		.take(BATCH);
	for (const report of reports) {
		await ctx.db.patch("kit_reports", report._id, {
			email: undefined,
			handledAt: Date.now(),
			...(report.surface === "web" ? { note: undefined } : {}),
		});
		if (decided) {
			await noteLookedAt(ctx, report, decided.kitId);
		}
	}
	if (reports.length === BATCH) {
		await ctx.scheduler.runAfter(0, internal.kits.reportCases.finish, {
			caseId,
		});
	}
}

export const finish = internalMutation({
	args: { caseId: v.id("kit_report_cases") },
	handler: async (ctx, { caseId }) => {
		await finishBatch(ctx, caseId);
		return null;
	},
	returns: v.null(),
});

/**
 * Account deletion and a data wipe: what they reported stays, for the team to
 * decide on, without them; what they hid goes. Returns true while more remain.
 */
export async function drainKitReports(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const moreHides = await drainKitHides(ctx, profileId);
	const reports = await ctx.db
		.query("kit_reports")
		.withIndex("by_reporterId_and_caseId", (q) => q.eq("reporterId", profileId))
		.take(BATCH);
	for (const { _id } of reports) {
		await ctx.db.patch("kit_reports", _id, {
			note: undefined,
			reporterId: undefined,
		});
	}
	return moreHides || reports.length === BATCH;
}
