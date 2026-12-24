import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import {
	delistingOf,
	delistKit,
	fromShelf,
	relistKit,
	upholdDelisting,
} from "../kits/delist";
import { holdsTakenDown, sentLinkOf } from "../kits/links";
import { closeCase, openCaseOf } from "../kits/reportCases";
import {
	creditValidator,
	makerTypeValidator,
	reportCaseStateValidator,
	reportReasonValidator,
	reportSurfaceValidator,
	reviewReasonValidator,
	shelfStateValidator,
	whyReasonValidator,
} from "../kits/validators";
import { flagBanned, flagReport } from "../kits/watch";
import { adminMutation, adminQuery } from "../lib/adminAuth";
import type { KitWhyReason } from "../lib/shared";
import { ADMIN_LIST_LIMIT } from "./edits";
import { decisionOf, refuse } from "./kitDecision";
import {
	staffMaker,
	staffMakerValidator,
	staffVersion,
	staffVersionValidator,
} from "./kitView";
import { ownsKit } from "./ownKit";

/**
 * Admin's Reports screen and a kit page's Delist and Relist (#1247, #1228). A
 * case is every open report of one kit, decided once: dismissed, which puts back
 * a kit a report had delisted, or upheld, which delists it with a reason for its
 * maker, or takes it or an item of it down (`./kitTakedowns.ts`). Never who sent a report: only how many did. Each decision is audited.
 */

const REPORTS_SHOWN = 200;
const CASES_SHOWN = 20;

const caseFields = {
	dueAt: v.number(),
	id: v.id("kit_report_cases"),
	kitId: v.id("kits"),
	openedAt: v.number(),
	/** People who reported it; each web report counts as one. */
	reports: v.number(),
	serious: v.boolean(),
	state: reportCaseStateValidator,
};

const reportsOf = (ctx: QueryCtx, caseId: Id<"kit_report_cases">) =>
	ctx.db
		.query("kit_reports")
		.withIndex("by_caseId_and_handledAt", (q) => q.eq("caseId", caseId))
		.order("desc")
		.take(REPORTS_SHOWN);

/** What a case calls its kit: the version last reported, which someone else had. */
const versionReported = async (
	ctx: QueryCtx,
	reports: readonly Doc<"kit_reports">[]
) => {
	const [last] = reports;
	return last ? await ctx.db.get("kit_versions", last.versionId) : null;
};

const caseRowValidator = v.object({
	...caseFields,
	makerType: makerTypeValidator,
	name: v.string(),
	/** This admin made or entered it, so another decides. */
	own: v.boolean(),
	/** What it was reported for, each reason once; empty on their own kit. */
	reasons: v.array(reportReasonValidator),
});

/** Open cases: serious ones first, then the one with the least time left. */
export const listCases = adminQuery({
	args: {},
	handler: async (ctx) => {
		const rows: Infer<typeof caseRowValidator>[] = [];
		for (const serious of [true, false]) {
			const cases = await ctx.db
				.query("kit_report_cases")
				.withIndex("by_state_and_serious_and_dueAt", (q) =>
					q.eq("state", "open").eq("serious", serious)
				)
				.take(ADMIN_LIST_LIMIT);
			for (const { _id: id, dueAt, kitId, openedAt, state } of cases) {
				const kit = await ctx.db.get("kits", kitId);
				const reports = await reportsOf(ctx, id);
				const version = await versionReported(ctx, reports);
				if (kit && version) {
					const own = await ownsKit(ctx, kit);
					rows.push({
						dueAt,
						id,
						kitId,
						makerType: kit.makerType,
						name: version.name,
						openedAt,
						own,
						reasons: own
							? []
							: [...new Set(reports.map(({ reason }) => reason))],
						reports: reports.length,
						serious,
						state,
					});
				}
			}
		}
		return rows;
	},
	returns: v.array(caseRowValidator),
});

const staffReportValidator = v.object({
	createdAt: v.number(),
	/** From the web, to answer them; gone once the case is decided. */
	email: v.optional(v.string()),
	id: v.id("kit_reports"),
	/** From the web, gone with the email. */
	note: v.optional(v.string()),
	reason: reportReasonValidator,
	spam: v.optional(v.literal(true)),
	surface: reportSurfaceValidator,
	/** The number of the version they had. */
	version: v.optional(v.number()),
});

/** One case: every report, without who sent it, and the version they had. */
export const openCase = adminQuery({
	args: { caseId: v.string() },
	handler: async (ctx, args) => {
		const id = ctx.db.normalizeId("kit_report_cases", args.caseId);
		const found = id ? await ctx.db.get("kit_report_cases", id) : null;
		const kit = found && (await ctx.db.get("kits", found.kitId));
		if (!(found && kit)) {
			return null;
		}
		const reports = await reportsOf(ctx, found._id);
		const version = await versionReported(ctx, reports);
		if (!version) {
			return null;
		}
		const own = await ownsKit(ctx, kit);
		const list: Infer<typeof staffReportValidator>[] = [];
		for (const report of own ? [] : reports) {
			const had = await ctx.db.get("kit_versions", report.versionId);
			list.push({
				createdAt: report.createdAt,
				email: report.email,
				id: report._id,
				note: report.note,
				reason: report.reason,
				spam: report.spam,
				surface: report.surface,
				version: had?.number,
			});
		}
		return {
			credit: kit.credit,
			decidedAt: found.decidedAt,
			decidedBy: found.decidedBy,
			dueAt: found.dueAt,
			id: found._id,
			kitId: kit._id,
			list,
			maker: await staffMaker(ctx, kit.makerType, kit.makerUserId),
			openedAt: found.openedAt,
			own,
			reports: reports.length,
			serious: found.serious,
			shelf: kit.shelf,
			state: found.state,
			version: await staffVersion(ctx, kit, version),
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			...caseFields,
			credit: v.optional(creditValidator),
			decidedAt: v.optional(v.number()),
			decidedBy: v.optional(v.string()),
			/** Empty on their own kit: no maker learns what a report says. */
			list: v.array(staffReportValidator),
			maker: staffMakerValidator,
			own: v.boolean(),
			shelf: shelfStateValidator,
			version: staffVersionValidator,
		})
	),
});

export const auditRow = (
	ctx: MutationCtx & { identity: { subject: string } },
	kitId: Id<"kits">,
	action: Extract<
		Doc<"admin_audit_log">["action"],
		| "kit_delist"
		| "kit_item_takedown"
		| "kit_maker_lift"
		| "kit_maker_pause"
		| "kit_relist"
		| "kit_report_dismiss"
		| "kit_report_uphold"
		| "kit_takedown"
	>
) =>
	ctx.db.insert("admin_audit_log", {
		action,
		adminClerkUserId: ctx.identity.subject,
		at: Date.now(),
		kitId,
	});

type AdminCtx = MutationCtx & {
	identity: { subject: string; tokenIdentifier: string };
};

interface Reported {
	/**
	 * When it was reported or, if it was delisted by then, when that was: what an
	 * admin found from then on is one find. Read before a takedown ends the delisting.
	 */
	foundSince: number;
	kit: Doc<"kits">;
	/** The kit was on the shelf when it was reported, or is as it's decided. */
	onShelf: boolean;
	open: Doc<"kit_report_cases">;
}

/**
 * Closes a report that was right. If the kit was on the shelf, it's flagged on
 * Watch, and as banned content for a reason that is: its maker may have taken it
 * off, or left, since.
 */
export async function upholdCase(
	ctx: MutationCtx,
	{ foundSince, onShelf, open }: Reported,
	{ admin, reason }: { admin: string; reason?: KitWhyReason }
): Promise<void> {
	await closeCase(ctx, open, "upheld", admin);
	if (onShelf) {
		await flagReport(ctx, open);
		await flagBanned(ctx, open.kitId, reason, foundSince);
	}
}

/** An open report, on a kit that isn't this admin's own; refused once someone decided it. */
export async function decidable(
	ctx: AdminCtx,
	caseId: Id<"kit_report_cases">
): Promise<Reported> {
	const open = await ctx.db.get("kit_report_cases", caseId);
	const kit = open && (await ctx.db.get("kits", open.kitId));
	if (!(open && kit)) {
		throw refuse("case_not_found", "This report isn't here any more");
	}
	if (open.state !== "open") {
		throw refuse("case_decided", "This report was already decided");
	}
	if (await ownsKit(ctx, kit)) {
		throw refuse(
			"own_kit",
			"You made or entered this kit: another admin decides"
		);
	}
	const delisting = await delistingOf(ctx, kit);
	return {
		foundSince: Math.min(open.openedAt, delisting?.at ?? open.openedAt),
		kit,
		onShelf: open.onShelf ?? (await fromShelf(ctx, kit)),
		open,
	};
}

const whyArgs = {
	note: v.optional(v.string()),
	reason: v.optional(reviewReasonValidator),
};

/** Nothing's wrong with the kit: it goes back if a report took it off. */
export const dismiss = adminMutation({
	args: { caseId: v.id("kit_report_cases") },
	handler: async (ctx, { caseId }) => {
		const { kit, open } = await decidable(ctx, caseId);
		const delisting = await delistingOf(ctx, kit);
		if (delisting && !delisting.admin) {
			await relistKit(ctx, kit, { dismissed: true });
		}
		await closeCase(ctx, open, "dismissed", ctx.identity.subject);
		await auditRow(ctx, kit._id, "kit_report_dismiss");
		return null;
	},
	returns: v.null(),
});

/** The report is right: the kit is off the shelf until it's fixed, and its maker reads why. */
export const uphold = adminMutation({
	args: { ...whyArgs, caseId: v.id("kit_report_cases") },
	handler: async (ctx, { caseId, ...args }) => {
		const reported = await decidable(ctx, caseId);
		const { kit } = reported;
		const why = {
			...decisionOf({ ...args, kind: undefined, outcome: "rejected" }),
			admin: ctx.identity.subject,
		};
		const delisting = await delistingOf(ctx, kit);
		if (delisting) {
			await upholdDelisting(ctx, kit, delisting, why);
		} else {
			await delistKit(ctx, kit, why);
		}
		await upholdCase(ctx, reported, why);
		await auditRow(ctx, kit._id, "kit_report_uphold");
		return null;
	},
	returns: v.null(),
});

/** The kit a page's Delist, Relist or Take down is about: a reported one is decided under Reports. */
export async function unreported(
	ctx: MutationCtx,
	kitId: Id<"kits">
): Promise<Doc<"kits">> {
	const kit = await ctx.db.get("kits", kitId);
	if (!kit) {
		throw refuse("kit_not_found", "This kit isn't here any more");
	}
	if (await openCaseOf(ctx, kitId)) {
		throw refuse("report_open", "This kit was reported: decide that first");
	}
	return kit;
}

/** Whether anyone new can get the kit now, so there's something to take away. */
export const canDelist = async (
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<boolean> =>
	kit.shelf === "listed" ||
	(kit.shelf === "none" && (await sentLinkOf(ctx, kit._id)) !== null);

/** Takes a kit off the shelf, or closes a link-only one's link, until it's fixed. */
export const delist = adminMutation({
	args: { ...whyArgs, kitId: v.id("kits") },
	handler: async (ctx, { kitId, ...args }) => {
		const kit = await unreported(ctx, kitId);
		if (!(await canDelist(ctx, kit))) {
			throw refuse("not_listed", "Nobody can get this kit now");
		}
		await delistKit(ctx, kit, {
			...decisionOf({ ...args, kind: undefined, outcome: "rejected" }),
			admin: ctx.identity.subject,
		});
		await auditRow(ctx, kitId, "kit_delist");
		return null;
	},
	returns: v.null(),
});

/**
 * Puts a delisted kit back as it was, without a new version of it. Not one whose
 * version still has an item that was taken down (#1248).
 */
export const relist = adminMutation({
	args: { kitId: v.id("kits") },
	handler: async (ctx, { kitId }) => {
		const kit = await unreported(ctx, kitId);
		if (kit.shelf !== "delisted") {
			throw refuse("not_delisted", "This kit isn't delisted");
		}
		if (await ownsKit(ctx, kit)) {
			throw refuse(
				"own_kit",
				"You made or entered this kit: another admin decides"
			);
		}
		if (await liveHoldsTakenDown(ctx, kit)) {
			throw refuse(
				"item_taken_down",
				"An item of it was taken down: it goes back with a version without it"
			);
		}
		await relistKit(ctx, kit);
		await auditRow(ctx, kitId, "kit_relist");
		return null;
	},
	returns: v.null(),
});

/** A kit's cases as its page lists them, newest first, the open one too. */
export const kitCaseValidator = v.object({
	...caseFields,
	decidedAt: v.optional(v.number()),
	decidedBy: v.optional(v.string()),
});

export async function casesOf(
	ctx: QueryCtx,
	kitId: Id<"kits">
): Promise<Infer<typeof kitCaseValidator>[]> {
	const cases = await ctx.db
		.query("kit_report_cases")
		.withIndex("by_kitId_and_openedAt", (q) => q.eq("kitId", kitId))
		.order("desc")
		.take(CASES_SHOWN);
	const rows: Infer<typeof kitCaseValidator>[] = [];
	for (const found of cases) {
		rows.push({
			decidedAt: found.decidedAt,
			decidedBy: found.decidedBy,
			dueAt: found.dueAt,
			id: found._id,
			kitId,
			openedAt: found.openedAt,
			reports: (await reportsOf(ctx, found._id)).length,
			serious: found.serious,
			state: found.state,
		});
	}
	return rows;
}

/** Whether relisting it as it is would bring back an item that was taken down (#1248). */
async function liveHoldsTakenDown(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<boolean> {
	const live =
		kit.liveVersionId && (await ctx.db.get("kit_versions", kit.liveVersionId));
	return live ? holdsTakenDown(kit, live) : false;
}

/** That a kit is off the shelf until it's fixed, since when, and why. */
export const staffDelistingValidator = v.object({
	/** Unset while only a report has. */
	admin: v.optional(v.string()),
	at: v.number(),
	from: v.union(v.literal("none"), v.literal("listed")),
	/** Its version still has an item that was taken down: only another puts it back. */
	itemTakenDown: v.optional(v.literal(true)),
	note: v.optional(v.string()),
	reason: v.optional(whyReasonValidator),
});

export async function staffDelisting(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<Infer<typeof staffDelistingValidator> | undefined> {
	const delisting = await delistingOf(ctx, kit);
	if (!delisting) {
		return;
	}
	const { admin, at, from, note, reason } = delisting;
	return {
		admin,
		at,
		from,
		note,
		reason,
		...((await liveHoldsTakenDown(ctx, kit))
			? { itemTakenDown: true as const }
			: {}),
	};
}
