import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { itemNamed } from "../kits/installItems";
import { itemTakenDown } from "../kits/links";
import { neverShared } from "../kits/neverShared";
import { closeCase } from "../kits/reportCases";
import {
	liftMaker,
	makerPaused,
	pauseMaker,
	standingOf,
} from "../kits/standing";
import { takeDownItem, takeDownKit } from "../kits/takedown";
import { takedownReasonValidator } from "../kits/validators";
import { adminMutation } from "../lib/adminAuth";
import { KIT_REVIEW } from "../lib/shared";
import { refuse } from "./kitDecision";
import { auditRow, decidable, unreported } from "./kitReports";
import { staffItemNamed } from "./kitView";
import { isMaker, ownsKit } from "./ownKit";

/**
 * Taking a kit or one item of it down, and pausing its maker by hand (#1248,
 * #1228), from the kit's page or a report of it. One admin does it, at once: what
 * holds them is typing the kit's name first, which is the screen's to ask. Each is
 * audited.
 */

type AdminCtx = MutationCtx & {
	identity: { subject: string; tokenIdentifier: string };
};

async function kitOf(
	ctx: MutationCtx,
	kitId: Id<"kits">
): Promise<Doc<"kits">> {
	const kit = await ctx.db.get("kits", kitId);
	if (!kit || neverShared(kit)) {
		throw refuse("kit_not_found", "This kit isn't here any more");
	}
	return kit;
}

/**
 * For what's banned for everyone, child safety or illegal content: the kit, or
 * with `itemKey` that item, goes from every copy for good. `caseId` is the report
 * it answers, which it upholds: a kit with one open is decided there. An item only
 * older copies had doesn't answer it (`reportOpen`), since what people get now is
 * still to be looked at.
 */
export const takeDown = adminMutation({
	args: {
		caseId: v.optional(v.id("kit_report_cases")),
		itemKey: v.optional(v.string()),
		kitId: v.id("kits"),
		note: v.optional(v.string()),
		reason: takedownReasonValidator,
	},
	handler: async (ctx, { caseId, itemKey, kitId, reason, ...args }) => {
		const answered = caseId && (await decidable(ctx, caseId));
		if (answered && answered.kit._id !== kitId) {
			throw refuse("case_not_found", "This report is of another kit");
		}
		const kit = await kitOf(ctx, kitId);
		if (await ownsKit(ctx, kit)) {
			throw refuse(
				"own_kit",
				"You made or entered this kit: another admin decides"
			);
		}
		if (kit.shelf === "taken_down") {
			throw refuse("taken_down", "This kit was already taken down");
		}
		if (!answered) {
			await unreported(ctx, kitId);
		}
		const note = args.note?.trim() || undefined;
		if ((note?.length ?? 0) > KIT_REVIEW.noteMaxChars) {
			throw refuse("invalid_args", "The note is too long");
		}
		const admin = ctx.identity.subject;
		let answersReport = true;
		if (itemKey === undefined) {
			await takeDownKit(ctx, kit, { admin, note, reason });
		} else {
			if (itemTakenDown(kit, itemKey)) {
				throw refuse("taken_down", "This item was already taken down");
			}
			if (!(await itemNamed(ctx, kitId, itemKey))) {
				throw refuse("item_not_found", "This kit never had that item");
			}
			answersReport = await takeDownItem(ctx, kit, itemKey, {
				admin,
				note,
				reason,
			});
		}
		if (answered && answersReport) {
			await closeCase(ctx, answered.open, "upheld", admin);
		}
		await auditRow(
			ctx,
			kitId,
			itemKey === undefined ? "kit_takedown" : "kit_item_takedown"
		);
		return { reportOpen: answered !== undefined && !answersReport };
	},
	returns: v.object({ reportOpen: v.boolean() }),
});

/** Whose submissions a kit's page pauses or lifts: never an admin's own. */
async function makerOf(
	ctx: AdminCtx,
	kitId: Id<"kits">
): Promise<{ kit: Doc<"kits">; makerId: Id<"emotional_profiles"> }> {
	const kit = await kitOf(ctx, kitId);
	const makerId = kit.makerUserId;
	if (!makerId) {
		throw refuse("no_maker", "Nobody's submissions to pause: it has no maker");
	}
	if (await isMaker(ctx, makerId)) {
		throw refuse("own_kit", "You made this kit: another admin decides");
	}
	return { kit, makerId };
}

/**
 * Holds back this kit's maker from the shelf until an admin lifts it. Their kits
 * stay. A pause the rules gave becomes this admin's (`pauseMaker`).
 */
export const pause = adminMutation({
	args: { kitId: v.id("kits") },
	handler: async (ctx, { kitId }) => {
		const { kit, makerId } = await makerOf(ctx, kitId);
		if ((await standingOf(ctx, makerId))?.pausedBy) {
			throw refuse("already_paused", "An admin paused this maker already");
		}
		await pauseMaker(ctx, makerId, kit, { pausedBy: ctx.identity.subject });
		await auditRow(ctx, kitId, "kit_maker_pause");
		return null;
	},
	returns: v.null(),
});

/** Lifts a pause, whatever it was for. */
export const lift = adminMutation({
	args: { kitId: v.id("kits") },
	handler: async (ctx, { kitId }) => {
		const { makerId } = await makerOf(ctx, kitId);
		if (!(await makerPaused(ctx, makerId))) {
			throw refuse("not_paused", "This maker isn't paused");
		}
		await liftMaker(ctx, makerId);
		await auditRow(ctx, kitId, "kit_maker_lift");
		return null;
	},
	returns: v.null(),
});

const TAKEDOWNS_SHOWN = 50;

/** What was taken down of a kit, newest first: the kit, or an item of it. */
export const staffTakedownValidator = v.object({
	admin: v.string(),
	at: v.number(),
	/** The item, as staff could last read it (`staffItemNamed`); unset for the whole kit. */
	item: v.optional(v.string()),
	note: v.optional(v.string()),
	reason: takedownReasonValidator,
	/** Some of it is still in people's copies (`kits/takedown.purge`), though none opens it. */
	unfinished: v.optional(v.literal(true)),
});

export async function staffTakedowns(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<Infer<typeof staffTakedownValidator>[]> {
	const takedowns = await ctx.db
		.query("kit_takedowns")
		.withIndex("by_kitId_and_at", (q) => q.eq("kitId", kit._id))
		.order("desc")
		.take(TAKEDOWNS_SHOWN);
	const rows: Infer<typeof staffTakedownValidator>[] = [];
	for (const { admin, at, itemKey, note, purgedAt, reason } of takedowns) {
		const item = itemKey && (await staffItemNamed(ctx, kit, itemKey));
		rows.push({
			admin,
			at,
			note,
			reason,
			...(item ? { item } : {}),
			...(purgedAt === undefined ? { unfinished: true } : {}),
		});
	}
	return rows;
}
