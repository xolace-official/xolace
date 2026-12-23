import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { localDay } from "../ai/context";
import { contentAvailable } from "../kits/content";
import { activeExercises, exerciseName } from "../kits/draftSources";
import { keptKit, stableKeys } from "../kits/kept";
import { itemTakenDown } from "../kits/links";
import { keepsLive, savedVersion } from "../kits/read";
import { callOffReview, decidedOn, kindSent } from "../kits/reviews";
import { sameKit } from "../kits/updates";
import {
	type KitCredit,
	type KitItem,
	type MadeItem,
	madeItemValidator,
	partnerApprovalValidator,
} from "../kits/validators";
import { withdrawKit } from "../kits/withdraw";
import { adminMutation, adminQuery } from "../lib/adminAuth";
import { KIT_PARTNER_LIMITS, KIT_REVIEW } from "../lib/shared";
import { SPECIALTIES } from "../lib/specialties";
import { isEntered, needsOf } from "./enteredKit";
import { refuse } from "./kitDecision";
import { assertNeeds } from "./kitShelf";

/**
 * Admin's "New kit" (#1246): a team kit, or one made with a partner, entered by
 * an admin since neither has an account. It has no maker, only a credit, and it
 * waits in the same Queue as anyone's: another admin than the one who entered it
 * approves it (`./kits.ts` `decide`). A change is a new version entered the same
 * way. Each entry and withdrawal is audited.
 */

const partnerValidator = v.object({
	...partnerApprovalValidator.fields,
	/** As the credit reads: "With ‹name›". */
	name: v.string(),
	/** The admin's: `approvedOn` is their day. */
	timezone: v.string(),
});
type Partner = Infer<typeof partnerValidator>;

const entryFields = {
	coverKey: v.string(),
	forWhen: v.string(),
	/** By stable keys; an item sent with its `itemKey` stays that item. */
	items: v.array(madeItemValidator),
	name: v.string(),
	needs: v.array(v.string()),
	/** Who it's made with, and that they approved this wording; none on a team kit. */
	partner: v.optional(partnerValidator),
};

/** More tracks and reads than there are. */
const CONTENT_READ = 1000;

const contentOption = v.object({ key: v.string(), name: v.string() });

const byName = (a: { name: string }, b: { name: string }) =>
	a.name.localeCompare(b.name);

/** What an item can open, by the key it's the same by on every deployment. */
export const content = adminQuery({
	args: {},
	handler: async (ctx) => {
		const exercises = await activeExercises(ctx);
		const tracks = await ctx.db
			.query("audio_tracks")
			.withIndex("by_active", (q) => q.eq("active", true))
			.take(CONTENT_READ);
		const reads = await ctx.db
			.query("library_entries")
			.withIndex("by_active_and_kind", (q) => q.eq("active", true))
			.take(CONTENT_READ);
		const bySlug = (
			rows: { retiredAt?: number; slug: string; title: string }[]
		) =>
			rows
				.filter(({ retiredAt }) => retiredAt === undefined)
				.map(({ slug, title }) => ({ key: slug, name: title }))
				.sort(byName);
		return {
			exercise: exercises
				.map(({ title }) => ({ key: title, name: exerciseName(title) }))
				.sort(byName),
			read: bySlug(reads),
			track: bySlug(tracks),
			xolacer: SPECIALTIES.map(({ pickerLabel, slug }) => ({
				key: slug,
				name: pickerLabel,
			})),
		};
	},
	returns: v.object({
		exercise: v.array(contentOption),
		read: v.array(contentOption),
		track: v.array(contentOption),
		xolacer: v.array(contentOption),
	}),
});

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A real day, today where the admin is at the latest. */
function isDayBy(day: string, today: string): boolean {
	const at = DAY.test(day) ? Date.parse(day) : Number.NaN;
	// 31 February reads as 3 March, which isn't the day they gave.
	return new Date(at || 0).toISOString().startsWith(day) && day <= today;
}

const partnerName = (credit: KitCredit | undefined) =>
	credit?.kind === "partner" ? credit.name : undefined;

/** What the shelf will credit, and what's kept of the partner's approval. */
function creditOf(
	partner: Partner | undefined,
	now: number
): Pick<Doc<"kit_reviews">, "partnerApproval"> & { credit: KitCredit } {
	if (!partner) {
		return { credit: { kind: "team" } };
	}
	const name = partner.name.trim();
	const keptAt = partner.keptAt.trim();
	if (!name || name.length > KIT_PARTNER_LIMITS.nameMaxChars) {
		throw refuse("invalid_args", "Give the partner's name");
	}
	if (!isDayBy(partner.approvedOn, localDay(now, partner.timezone))) {
		throw refuse(
			"invalid_args",
			"Give the day the partner approved it, today at the latest"
		);
	}
	if (!keptAt || keptAt.length > KIT_PARTNER_LIMITS.keptAtMaxChars) {
		throw refuse("invalid_args", "Say where the partner's approval is kept");
	}
	return {
		credit: { kind: "partner", name },
		partnerApproval: { approvedOn: partner.approvedOn, keptAt },
	};
}

/** The words as they're kept, each item opening something that's there. */
async function keptEntry(
	ctx: MutationCtx,
	args: {
		coverKey: string;
		forWhen: string;
		items: MadeItem[];
		name: string;
		needs: string[];
	},
	before: ReadonlyMap<string, KitItem>,
	/** What the kit is under now. */
	under: readonly string[]
) {
	await assertNeeds(ctx, args.needs, under);
	const kept = keptKit(args, stableKeys(before));
	if (!kept) {
		throw refuse("invalid_args", "Something is missing or too long");
	}
	for (const item of kept.items) {
		// A piece is its maker's own, and nobody's here.
		if (item.kind === "piece" || !(await contentAvailable(ctx, item))) {
			throw refuse(
				"content_unavailable",
				`"${item.name}" opens something that isn't there`
			);
		}
	}
	// Staff typed these: Xolace suggested nothing, so no flag of it was kept.
	const items = kept.items.map(
		(item): KitItem => ({ ...item, draftedBy: "maker", keptFlags: undefined })
	);
	return { ...kept, items, needs: args.needs };
}

/**
 * Sends an entered version to the Queue, in place of one still waiting there. The
 * audit says which needs it would put the kit under instead of its own.
 */
async function sendToQueue(
	ctx: MutationCtx & { identity: { subject: string } },
	kit: Doc<"kits">,
	{ _id: versionId, needs }: { _id: Id<"kit_versions">; needs: string[] },
	{ now, ...credited }: ReturnType<typeof creditOf> & { now: number }
): Promise<Id<"kit_reviews">> {
	const enteredBy = ctx.identity.subject;
	const reviewId = await ctx.db.insert("kit_reviews", {
		...credited,
		dueAt: now + KIT_REVIEW.dueMs,
		enteredBy,
		...kindSent(kit),
		kitId: kit._id,
		makerType: kit.makerType,
		state: "waiting",
		submittedAt: now,
		versionId,
	});
	await ctx.db.patch("kits", kit._id, {
		pendingReviewId: reviewId,
		submittedAt: kit.submittedAt ?? now,
	});
	await ctx.db.insert("admin_audit_log", {
		action: "kit_enter",
		adminClerkUserId: enteredBy,
		at: now,
		kitId: kit._id,
		...(needs.join() === kit.needs.join()
			? {}
			: { kitNeeds: { from: kit.needs, to: needs } }),
	});
	return reviewId;
}

/** Enters a kit: off the shelf until another admin approves it. */
export const enter = adminMutation({
	args: entryFields,
	handler: async (ctx, { partner, ...args }) => {
		const now = Date.now();
		const credited = creditOf(partner, now);
		const kept = await keptEntry(ctx, args, new Map(), []);
		const { needs } = kept;
		const kitId = await ctx.db.insert("kits", {
			coverKey: kept.coverKey,
			createdAt: now,
			credit: credited.credit,
			makerType: partner ? "partner" : "team",
			needs,
			shelf: "none",
		});
		const versionId = await ctx.db.insert("kit_versions", {
			...kept,
			createdAt: now,
			kitId,
			language: "en",
			number: 1,
		});
		await ctx.db.patch("kits", kitId, { liveVersionId: versionId });
		const kit = await ctx.db.get("kits", kitId);
		if (!kit) {
			throw new Error("The kit just entered is gone");
		}
		const reviewId = await sendToQueue(
			ctx,
			kit,
			{ _id: versionId, needs },
			{ ...credited, now }
		);
		return { kitId, reviewId };
	},
	returns: v.object({ kitId: v.id("kits"), reviewId: v.id("kit_reviews") }),
});

/** Whether the last decision on the kit was to turn down just this. */
async function justTurnedDown(
	ctx: MutationCtx,
	kit: Doc<"kits">,
	kept: Parameters<typeof sameKit>[0] & { needs: string[] },
	{ credit, partnerApproval }: ReturnType<typeof creditOf>
): Promise<boolean> {
	const last = await decidedOn(ctx, kit._id).first();
	if (!last || last.state === "approved") {
		return false;
	}
	const version = await ctx.db.get("kit_versions", last.versionId);
	return (
		version !== null &&
		sameKit(kept, version) &&
		kept.needs.join() === needsOf(kit, version).join() &&
		partnerName(credit) === partnerName(last.credit) &&
		partnerApproval?.approvedOn === last.partnerApproval?.approvedOn &&
		partnerApproval?.keptAt === last.partnerApproval?.keptAt
	);
}

/**
 * Enters a new version of a team or partner kit, from the last one saved. On the
 * shelf or delisted the kit stays as it is until another admin approves this one; one still
 * waiting is called off, so there's one to decide on. Its needs go with it:
 * they're the kit's once this version is approved.
 */
export const enterVersion = adminMutation({
	args: {
		...entryFields,
		/** The version they started from: a later one is refused as `changed`. */
		from: v.id("kit_versions"),
		kitId: v.id("kits"),
	},
	handler: async (ctx, { from, kitId, partner, ...args }) => {
		const now = Date.now();
		const kit = await ctx.db.get("kits", kitId);
		const saved = kit && (await savedVersion(ctx, kit));
		if (!(kit && saved && isEntered(kit))) {
			throw refuse("not_entered", "Only its maker can change this kit");
		}
		if (kit.shelf !== "none" && !keepsLive(kit)) {
			throw refuse("not_entered", "This kit was taken off the shelf");
		}
		if (saved._id !== from) {
			throw refuse(
				"changed",
				"Another admin entered a version since: reload and start from that one"
			);
		}
		if ((kit.makerType === "partner") !== (partner !== undefined)) {
			throw refuse("invalid_args", "A partner's kit stays the partner's");
		}
		const credited = creditOf(partner, now);
		const before = new Map(saved.items.map((item) => [item.itemKey, item]));
		const kept = await keptEntry(ctx, args, before, kit.needs);
		const takenDown = kept.items.find(({ itemKey }) =>
			itemTakenDown(kit, itemKey)
		);
		if (takenDown) {
			throw refuse(
				"item_taken_down",
				`"${takenDown.name}" was taken down: leave it out`
			);
		}
		if (await justTurnedDown(ctx, kit, kept, credited)) {
			throw refuse(
				"unchanged",
				"This is what was turned down: change it first"
			);
		}
		const live =
			keepsLive(kit) && kit.liveVersionId
				? await ctx.db.get("kit_versions", kit.liveVersionId)
				: null;
		if (
			live &&
			sameKit(kept, live) &&
			kept.needs.join() === kit.needs.join() &&
			partnerName(kit.credit) === partnerName(credited.credit)
		) {
			throw refuse(
				"unchanged",
				kit.shelf === "listed"
					? "This is what's on the shelf already"
					: "This is what was taken off the shelf: change it first"
			);
		}
		await callOffReview(ctx, kit);
		const newest = await ctx.db
			.query("kit_versions")
			.withIndex("by_kit_and_number", (q) => q.eq("kitId", kitId))
			.order("desc")
			.first();
		const versionId = await ctx.db.insert("kit_versions", {
			...kept,
			createdAt: now,
			kitId,
			language: saved.language,
			number: (newest ?? saved).number + 1,
		});
		await ctx.db.patch(
			"kits",
			kitId,
			live
				? { pendingVersionId: versionId }
				: { coverKey: kept.coverKey, liveVersionId: versionId }
		);
		return {
			kitId,
			reviewId: await sendToQueue(
				ctx,
				kit,
				{ _id: versionId, needs: kept.needs },
				{ ...credited, now }
			),
		};
	},
	returns: v.object({ kitId: v.id("kits"), reviewId: v.id("kit_reviews") }),
});

/**
 * Takes a team or partner kit off the shelf, or an entry that waits out of the
 * Queue: they have no account to do it from. The same withdrawal as a maker's.
 */
export const withdraw = adminMutation({
	args: { kitId: v.id("kits") },
	handler: async (ctx, { kitId }) => {
		const kit = await ctx.db.get("kits", kitId);
		if (!(kit && isEntered(kit))) {
			throw refuse("not_entered", "Only its maker can withdraw this kit");
		}
		if (
			kit.shelf !== "listed" &&
			!(kit.shelf === "none" && kit.pendingReviewId)
		) {
			throw refuse("not_listed", "This kit isn't on the shelf or in the queue");
		}
		await withdrawKit(ctx, kit);
		await ctx.db.insert("admin_audit_log", {
			action: "kit_withdraw",
			adminClerkUserId: ctx.identity.subject,
			at: Date.now(),
			kitId,
		});
		return null;
	},
	returns: v.null(),
});
