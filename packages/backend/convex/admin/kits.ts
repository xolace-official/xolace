import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { delistKit } from "../kits/delist";
import { madeState } from "../kits/mine";
import { neverShared } from "../kits/neverShared";
import { noteReview } from "../kits/notices";
import { keepsLive } from "../kits/read";
import { decidedOn, lastSent } from "../kits/reviews";
import { makerPaused } from "../kits/standing";
import { sameKit } from "../kits/updates";
import {
	creditValidator,
	makerTypeValidator,
	reviewKindValidator,
	reviewOutcomeValidator,
	reviewReasonValidator,
	shelfStateValidator,
} from "../kits/validators";
import { adminMutation, adminQuery } from "../lib/adminAuth";
import { KIT_REVIEW } from "../lib/shared";
import { ADMIN_LIST_LIMIT } from "./edits";
import { decisionOf, listOnShelf, refuse, reopenLink } from "./kitDecision";
import { kitDiff, kitDiffValidator } from "./kitDiff";
import {
	auditRow,
	canDelist,
	casesOf,
	kitCaseValidator,
	staffDelisting,
	staffDelistingValidator,
} from "./kitReports";
import { staffTakedowns, staffTakedownValidator } from "./kitTakedowns";
import {
	staffMaker,
	staffMakerValidator,
	staffReview,
	staffReviewValidator,
	staffVersion,
	staffVersionValidator,
} from "./kitView";
import { isMaker, ownsKit } from "./ownKit";

/**
 * Admin's Queue and Kits screens (#1244, #1228). An admin decides on the exact
 * version its maker sent, against the written review rules, and never edits it.
 * An approval is the only way onto the shelf, so it's also what a shelf kit's
 * link rests on. The decision and who made it stay on `kit_reviews`: that row
 * is the audit, and opening one isn't audited.
 */

const DAY_MS = 86_400_000;
/** "This week", with room for the browser's clock and time zone. */
const WORKLOAD_DAYS_MAX = 8;
const VERSIONS_SHOWN = 50;
const REVIEWS_SHOWN = 50;
const TAKEN_BACK_SHOWN = 50;
/** Each row reads its versions and reviews, so fewer than other lists. */
const KITS_READ = 500;

const kitVersionValidator = v.object({
	...staffVersionValidator.fields,
	createdAt: v.number(),
	/** The one on the shelf. */
	live: v.boolean(),
});

async function enteredWords(
	ctx: QueryCtx & { identity: { subject: string } },
	review: Doc<"kit_reviews">
): Promise<boolean> {
	const version = await ctx.db.get("kit_versions", review.versionId);
	for await (const { enteredBy, versionId } of ctx.db
		.query("kit_reviews")
		.withIndex("by_kitId_and_decidedAt", (q) => q.eq("kitId", review.kitId))) {
		if (enteredBy !== ctx.identity.subject) {
			continue;
		}
		const theirs = await ctx.db.get("kit_versions", versionId);
		if (
			versionId === review.versionId ||
			(version && theirs && sameKit(version, theirs))
		) {
			return true;
		}
	}
	return false;
}

/**
 * Whether this admin made the kit or entered it: nobody reviews their own. Words
 * they entered stay theirs when another admin sends the same ones again.
 */
async function isOwn(
	ctx: QueryCtx & { identity: { subject: string; tokenIdentifier: string } },
	review: Doc<"kit_reviews">
): Promise<boolean> {
	if (review.enteredBy && (await enteredWords(ctx, review))) {
		return true;
	}
	return await isMaker(ctx, review.makerUserId);
}

/** The rejection an appeal is about; null on anything else (#1245). */
const appealed = async (
	ctx: QueryCtx,
	{ appealOf }: Doc<"kit_reviews">
): Promise<Doc<"kit_reviews"> | null> =>
	appealOf ? await ctx.db.get("kit_reviews", appealOf) : null;

const queueRowValidator = v.object({
	/** Its maker asks for another look at a rejection. */
	appeal: v.boolean(),
	credit: v.optional(creditValidator),
	dueAt: v.number(),
	id: v.id("kit_reviews"),
	/** Unset on a kit's first way onto the shelf. */
	kind: v.optional(reviewKindValidator),
	makerType: makerTypeValidator,
	name: v.string(),
	/** This admin made it or entered it, so another decides. */
	own: v.boolean(),
	/** It appeals a decision of this admin's, so another decides. */
	rejectedIt: v.boolean(),
	submittedAt: v.number(),
});

/** Submissions waiting, the one with the least time left first. */
export const listQueue = adminQuery({
	args: {},
	handler: async (ctx) => {
		const waiting = await ctx.db
			.query("kit_reviews")
			.withIndex("by_state_and_dueAt", (q) => q.eq("state", "waiting"))
			.take(ADMIN_LIST_LIMIT);
		const rows: Infer<typeof queueRowValidator>[] = [];
		for (const review of waiting) {
			const version = await ctx.db.get("kit_versions", review.versionId);
			if (version) {
				const first = await appealed(ctx, review);
				rows.push({
					appeal: review.appealOf !== undefined,
					credit: review.credit,
					dueAt: review.dueAt,
					id: review._id,
					kind: review.kind,
					makerType: review.makerType,
					name: version.name,
					own: await isOwn(ctx, review),
					rejectedIt: first?.decidedBy === ctx.identity.subject,
					submittedAt: review.submittedAt,
				});
			}
		}
		return rows;
	},
	returns: v.array(queueRowValidator),
});

/**
 * The strip above the queue, and Overview's count: how much waits, since when,
 * how much is past due, and who decided how many since `since` (the start of
 * the admin's week). `now` and `since` come from the browser, since a query
 * can't read the clock.
 */
export const workload = adminQuery({
	args: { now: v.number(), since: v.number() },
	handler: async (ctx, args) => {
		const waiting = await ctx.db
			.query("kit_reviews")
			.withIndex("by_state_and_dueAt", (q) => q.eq("state", "waiting"))
			.take(ADMIN_LIST_LIMIT);
		const since = Math.max(args.since, args.now - WORKLOAD_DAYS_MAX * DAY_MS);
		const decided = await ctx.db
			.query("kit_reviews")
			.withIndex("by_decidedAt", (q) => q.gte("decidedAt", since))
			.take(ADMIN_LIST_LIMIT);
		const byAdmin = new Map<string, number>();
		for (const { decidedBy } of decided) {
			if (decidedBy) {
				byAdmin.set(decidedBy, (byAdmin.get(decidedBy) ?? 0) + 1);
			}
		}
		const oldest = waiting.reduce<number | undefined>(
			(at, { submittedAt }) => Math.min(at ?? submittedAt, submittedAt),
			undefined
		);
		return {
			decided: [...byAdmin]
				.map(([admin, count]) => ({ admin, count }))
				.sort((a, b) => b.count - a.count),
			...(oldest === undefined ? {} : { oldestAt: oldest }),
			overdue: waiting.filter(({ dueAt }) => dueAt < args.now).length,
			waiting: waiting.length,
		};
	},
	returns: v.object({
		/** Admins by Clerk id, the one with most first. */
		decided: v.array(v.object({ admin: v.string(), count: v.number() })),
		oldestAt: v.optional(v.number()),
		overdue: v.number(),
		waiting: v.number(),
	}),
});

/**
 * One review: the version it's about, who made it, and what was decided, if it
 * was. On a new version what it changes, on an appeal the first decision.
 */
export const openReview = adminQuery({
	args: { reviewId: v.string() },
	handler: async (ctx, args) => {
		const id = ctx.db.normalizeId("kit_reviews", args.reviewId);
		const review = id ? await ctx.db.get("kit_reviews", id) : null;
		const kit = review && (await ctx.db.get("kits", review.kitId));
		const version =
			review && (await ctx.db.get("kit_versions", review.versionId));
		if (!(review && kit && version)) {
			return null;
		}
		const first = await appealed(ctx, review);
		return {
			diff:
				review.state === "waiting" ? await kitDiff(ctx, kit, version) : null,
			first: first && staffReview(first),
			kitId: kit._id,
			maker: await staffMaker(ctx, review.makerType, review.makerUserId),
			own: await isOwn(ctx, review),
			rejectedIt: first?.decidedBy === ctx.identity.subject,
			review: staffReview(review),
			version: await staffVersion(ctx, kit, version),
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			/** What it changes on the shelf, while it waits (`./kitDiff.ts`). */
			diff: v.union(v.null(), kitDiffValidator),
			/** On an appeal, the rejection it's about. */
			first: v.union(v.null(), staffReviewValidator),
			kitId: v.id("kits"),
			maker: staffMakerValidator,
			own: v.boolean(),
			rejectedIt: v.boolean(),
			review: staffReviewValidator,
			version: staffVersionValidator,
		})
	),
});

/**
 * Decide on a submission. A kit that isn't approved needs a reason, which its
 * maker reads with the note. `rulesVersion` is the one the admin had open: if
 * the rules changed since, they read them first. An appeal goes to anyone but
 * the admin it's about. A listed kit whose content is gone is kept as it is, sent
 * to its maker, or, when `rejected`, delisted (#1247).
 */
export const decide = adminMutation({
	args: {
		note: v.optional(v.string()),
		outcome: reviewOutcomeValidator,
		reason: v.optional(reviewReasonValidator),
		reviewId: v.id("kit_reviews"),
		rulesVersion: v.string(),
	},
	handler: async (ctx, args) => {
		const review = await ctx.db.get("kit_reviews", args.reviewId);
		const kit = review && (await ctx.db.get("kits", review.kitId));
		if (!(review && kit) || review.state === "taken_back") {
			throw refuse("review_not_found", "This kit was taken back");
		}
		if (review.state !== "waiting") {
			throw refuse("review_decided", "This kit was already decided");
		}
		if (await isOwn(ctx, review)) {
			throw refuse(
				"own_kit",
				"You made or entered this kit: another admin decides"
			);
		}
		if ((await appealed(ctx, review))?.decidedBy === ctx.identity.subject) {
			throw refuse(
				"first_reviewer",
				"You rejected this kit: another admin decides on the appeal"
			);
		}
		const contentGone = review.kind === "content_gone";
		if (args.rulesVersion !== KIT_REVIEW.rulesVersion) {
			throw refuse(
				"rules_changed",
				"The review rules changed: reload and read them"
			);
		}
		const decision = decisionOf({ ...args, kind: review.kind });
		const now = Date.now();
		if (args.outcome === "approved" && !contentGone) {
			const put = review.kind === "link_fix" ? reopenLink : listOnShelf;
			await put(ctx, review, kit, now);
		}
		if (kit.pendingReviewId === review._id) {
			await ctx.db.patch("kits", kit._id, { pendingReviewId: undefined });
		}
		await ctx.db.patch("kit_reviews", review._id, {
			...decision,
			decidedAt: now,
			decidedBy: ctx.identity.subject,
			rulesVersion: args.rulesVersion,
			state: args.outcome,
		});
		await noteReview(ctx, review, args.outcome);
		if (contentGone && args.outcome === "rejected") {
			// As it is now: this review no longer waits on it.
			const decided = await ctx.db.get("kits", kit._id);
			if (decided) {
				await delistKit(ctx, decided, {
					...decision,
					admin: ctx.identity.subject,
				});
			}
			await auditRow(ctx, kit._id, "kit_delist");
		}
		return null;
	},
	returns: v.null(),
});

const kitRowValidator = v.object({
	createdAt: v.number(),
	credit: v.optional(creditValidator),
	id: v.id("kits"),
	listedAt: v.optional(v.number()),
	makerType: makerTypeValidator,
	name: v.string(),
	/** Its maker's submissions are paused. */
	paused: v.optional(v.literal(true)),
	/** Where it stands, as "Kits you made" works it out (`../kits/mine.ts`). */
	state: v.string(),
});

/**
 * Every kit anyone but its maker has had or was sent, newest first. A kit never
 * shared is its maker's alone, so it isn't here. `complete` is false past the cap.
 */
export const list = adminQuery({
	args: {},
	handler: async (ctx) => {
		const kits: Infer<typeof kitRowValidator>[] = [];
		const paused = new Map<Id<"emotional_profiles">, boolean>();
		const isPaused = async ({ makerUserId }: Doc<"kits">) => {
			if (!makerUserId) {
				return false;
			}
			const known = paused.get(makerUserId);
			const is = known ?? (await makerPaused(ctx, makerUserId));
			paused.set(makerUserId, is);
			return is;
		};
		let read = 0;
		for await (const kit of ctx.db.query("kits").order("desc")) {
			read += 1;
			if (read > KITS_READ) {
				return { complete: false, kits };
			}
			const version = !neverShared(kit) && (await staffLiveVersion(ctx, kit));
			if (version) {
				kits.push({
					createdAt: kit.createdAt,
					credit: kit.credit,
					id: kit._id,
					listedAt: kit.listedAt,
					makerType: kit.makerType,
					name: version.name,
					...((await isPaused(kit)) ? { paused: true as const } : {}),
					state: await madeState(ctx, kit),
				});
			}
		}
		return { complete: true, kits };
	},
	returns: v.object({
		complete: v.boolean(),
		kits: v.array(kitRowValidator),
	}),
});

/**
 * The versions of a kit staff may read: sent by link or to review (one taken
 * back too, since staff may have read it), or on the shelf. One saved and never sent is still its maker's alone.
 */
async function staffVersions(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	reviewed: ReadonlySet<Id<"kit_versions">>,
	limit = VERSIONS_SHOWN
): Promise<Doc<"kit_versions">[]> {
	const shown: Doc<"kit_versions">[] = [];
	// Read until enough are found: any number of unsent edits may come first.
	for await (const version of ctx.db
		.query("kit_versions")
		.withIndex("by_kit_and_number", (q) => q.eq("kitId", kit._id))
		.order("desc")) {
		if (
			version.sentAt !== undefined ||
			reviewed.has(version._id) ||
			version.reviewedAt !== undefined ||
			(kit.shelf !== "none" && version._id === kit.liveVersionId)
		) {
			shown.push(version);
		}
		if (shown.length === limit) {
			break;
		}
	}
	return shown;
}

/**
 * A kit's reviews, newest first: what waits, its maker's and the one the server
 * opened, and what was decided, apart from the ones its maker took back, so no
 * number of those hides either.
 */
async function reviewsOf(ctx: QueryCtx, kit: Doc<"kits">) {
	const waiting: Doc<"kit_reviews">[] = [];
	for (const id of [kit.pendingReviewId, kit.contentReviewId]) {
		const review = id && (await ctx.db.get("kit_reviews", id));
		if (review?.state === "waiting") {
			waiting.push(review);
		}
	}
	const undecided = await ctx.db
		.query("kit_reviews")
		.withIndex("by_kitId_and_decidedAt", (q) =>
			q.eq("kitId", kit._id).eq("decidedAt", undefined)
		)
		.order("desc")
		.take(TAKEN_BACK_SHOWN);
	return {
		reviews: [
			...waiting.sort((a, b) => b.submittedAt - a.submittedAt),
			...(await decidedOn(ctx, kit._id).take(REVIEWS_SHOWN)),
		],
		takenBack: undecided.filter(({ state }) => state === "taken_back"),
	};
}

/** What the list calls a kit: the version on the shelf or delisted, else the last staff may read. */
async function staffLiveVersion(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<Doc<"kit_versions"> | null | undefined> {
	if (keepsLive(kit) && kit.liveVersionId) {
		return await ctx.db.get("kit_versions", kit.liveVersionId);
	}
	// The last one sent is the newest of those: only the last version saved goes to review.
	const last = await lastSent(ctx, kit._id);
	const reviewed = new Set(last ? [last.versionId] : []);
	return (await staffVersions(ctx, kit, reviewed, 1))[0];
}

/** One kit's page: its maker, the versions staff may read, its reviews and its reports. */
export const get = adminQuery({
	args: { kitId: v.string() },
	handler: async (ctx, args) => {
		const id = ctx.db.normalizeId("kits", args.kitId);
		const kit = id ? await ctx.db.get("kits", id) : null;
		if (!kit || neverShared(kit)) {
			return null;
		}
		const { reviews, takenBack } = await reviewsOf(ctx, kit);
		const versions: Infer<typeof kitVersionValidator>[] = [];
		for (const version of await staffVersions(
			ctx,
			kit,
			new Set([...reviews, ...takenBack].map(({ versionId }) => versionId))
		)) {
			versions.push({
				...(await staffVersion(ctx, kit, version)),
				createdAt: version.createdAt,
				live: kit.shelf === "listed" && version._id === kit.liveVersionId,
			});
		}
		return {
			canDelist: await canDelist(ctx, kit),
			createdAt: kit.createdAt,
			credit: kit.credit,
			delisting: await staffDelisting(ctx, kit),
			id: kit._id,
			listedAt: kit.listedAt,
			maker: await staffMaker(ctx, kit.makerType, kit.makerUserId),
			own: await ownsKit(ctx, kit),
			reports: await casesOf(ctx, kit._id),
			reviews: reviews.map(staffReview),
			shelf: kit.shelf,
			state: await madeState(ctx, kit),
			takedowns: await staffTakedowns(ctx, kit._id),
			takenBack: takenBack.map(staffReview),
			versions,
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			/** On the shelf, or its link open: anyone new can get it. */
			canDelist: v.boolean(),
			createdAt: v.number(),
			credit: v.optional(creditValidator),
			/** Set while it's delisted. */
			delisting: v.optional(staffDelistingValidator),
			id: v.id("kits"),
			listedAt: v.optional(v.number()),
			maker: staffMakerValidator,
			/** This admin made or entered it, so another relists it or takes it down. */
			own: v.boolean(),
			reports: v.array(kitCaseValidator),
			reviews: v.array(staffReviewValidator),
			shelf: shelfStateValidator,
			state: v.string(),
			/** Of the whole kit or an item of it, newest first (#1248). */
			takedowns: v.array(staffTakedownValidator),
			/** Sent and taken back before anyone decided; the last ones only. */
			takenBack: v.array(staffReviewValidator),
			versions: v.array(kitVersionValidator),
		})
	),
});
