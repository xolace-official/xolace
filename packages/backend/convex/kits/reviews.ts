import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { ancestorsOf } from "./ancestors";
import { contentAvailable } from "./content";
import { carriesTakenDown } from "./takenWords";
import {
	type ReviewNotice,
	reviewReasonValidator,
	type StandingNotice,
} from "./validators";

/**
 * A kit's reviews as its maker and the rules read them (#1244, #1245). Its
 * maker's own are what they sent and what they appealed. One the server opened
 * because content was gone (`content_gone`) is about the kit, not about anything
 * they sent, so it never stands for a decision on their words.
 */

/** Whether its maker sent this one, or appealed with it. */
export const sentByMaker = ({
	kind,
}: Pick<Doc<"kit_reviews">, "kind">): boolean => kind !== "content_gone";

/**
 * Takes what waits out of the Queue before anyone decided on it. The row stays,
 * since staff may have read it.
 */
export async function callOffReview(
	ctx: MutationCtx,
	{ _id, pendingReviewId }: Pick<Doc<"kits">, "_id" | "pendingReviewId">
): Promise<void> {
	if (pendingReviewId) {
		await ctx.db.patch("kit_reviews", pendingReviewId, { state: "taken_back" });
		await ctx.db.patch("kits", _id, { pendingReviewId: undefined });
	}
}

/** What was decided on a kit, the last first. */
export const decidedOn = (ctx: QueryCtx, kitId: Id<"kits">) =>
	ctx.db
		.query("kit_reviews")
		.withIndex("by_kitId_and_decidedAt", (q) =>
			q.eq("kitId", kitId).gt("decidedAt", 0)
		)
		.order("desc");

/** The first its maker sent of these; `counts` narrows that. */
async function firstOwn(
	reviews: AsyncIterable<Doc<"kit_reviews">>,
	counts = sentByMaker
): Promise<Doc<"kit_reviews"> | null> {
	for await (const review of reviews) {
		if (counts(review)) {
			return review;
		}
	}
	return null;
}

/** The last one they sent, taken back or not: the credit to start from. */
export const lastSent = (ctx: QueryCtx, kitId: Id<"kits">) =>
	firstOwn(
		ctx.db
			.query("kit_reviews")
			.withIndex("by_kitId_and_submittedAt", (q) => q.eq("kitId", kitId))
			.order("desc")
	);

/** The last decision on what they sent: one taken back changed nothing. */
export const lastDecided = (ctx: QueryCtx, kitId: Id<"kits">) =>
	firstOwn(decidedOn(ctx, kitId));

/** The last decision on whether what they sent may go on the shelf. */
const lastForShelf = (ctx: QueryCtx, kitId: Id<"kits">) =>
	firstOwn(
		decidedOn(ctx, kitId),
		(review) => sentByMaker(review) && review.kind !== "link_fix"
	);

/**
 * The last decision that bears on where the kit is: one on its link alone counts
 * only while it's delisted.
 */
const lastHere = (ctx: QueryCtx, { _id, shelf }: Doc<"kits">) =>
	shelf === "delisted" ? lastDecided(ctx, _id) : lastForShelf(ctx, _id);

/** The last one they sent, decided or waiting. */
export async function latestReview(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<Doc<"kit_reviews"> | null> {
	return kit.pendingReviewId
		? await ctx.db.get("kit_reviews", kit.pendingReviewId)
		: await lastHere(ctx, kit);
}

/** The last decision on what they sent to get a kit back, since this delisting. */
export async function decidedOnFix(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<Doc<"kit_reviews"> | null> {
	const last = kit.delistingId ? await lastDecided(ctx, kit._id) : null;
	return last &&
		reviewedOn(last) === "delisted" &&
		!(await beforeDelisting(ctx, kit, last))
		? last
		: null;
}

/**
 * Whether a delisted kit's fix was rejected for good, but for an appeal: any fix
 * of one that was never on the shelf, whichever way back it was for, and any for
 * a link alone. One the team relists is over it.
 */
export async function fixRejected(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<boolean> {
	const last = await decidedOnFix(ctx, kit);
	return (
		last?.state === "rejected" &&
		(kit.listedAt === undefined || last.kind === "link_fix")
	);
}

/**
 * Whether this kit was rejected before it was ever on the shelf, or one of the
 * same maker's it was remixed from, however far back: a copy of their own is no
 * way round a rejection. Someone else's remix is their own kit, and gets its own
 * review. What was decided on its link alone (`link_fix`) says nothing of the
 * shelf, but a delisted kit's rejected fix closes both. Once a kit has been
 * approved, a rejection is about that update alone (#1245): its maker may send
 * another, and remixes of it are free to go; not once it was taken down (#1248),
 * though a remix may go once nothing of it is left (`./takenWords.ts`).
 */
export async function turnedDown(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<boolean> {
	return kit.shelf === "taken_down" || (await rejectedBefore(ctx, kit));
}

async function rejectedBefore(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<boolean> {
	if (kit.listedAt !== undefined) {
		return false;
	}
	if (await rejectedItself(ctx, kit)) {
		return true;
	}
	for await (const from of ancestorsOf(ctx, kit)) {
		if (from.makerUserId !== kit.makerUserId || from.listedAt !== undefined) {
			return false;
		}
		if (await rejectedItself(ctx, from)) {
			return true;
		}
	}
	return false;
}

/** For a kit that was never on the shelf. */
const rejectedItself = async (
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<boolean> =>
	(await fixRejected(ctx, kit)) ||
	(await lastForShelf(ctx, kit._id))?.state === "rejected";

/** The shelf state a kit has to be in for this review to decide anything. */
export function reviewedOn({ kind }: Pick<Doc<"kit_reviews">, "kind">) {
	if (kind === undefined) {
		return "none" as const;
	}
	return kind === "fix" || kind === "link_fix"
		? ("delisted" as const)
		: ("listed" as const);
}

/** What a version sent for review now is, by where its kit stands. */
export function kindSent({
	shelf,
}: Pick<Doc<"kits">, "shelf">): Pick<Doc<"kit_reviews">, "kind"> {
	if (shelf === "listed") {
		return { kind: "update" };
	}
	return shelf === "delisted" ? { kind: "fix" } : {};
}

/**
 * Whether they ever appealed this rejection: once, and one taken back counts,
 * but not one a delisting called off (#1247).
 */
async function appealedOnce(
	ctx: QueryCtx,
	rejection: Doc<"kit_reviews">
): Promise<boolean> {
	for await (const review of ctx.db
		.query("kit_reviews")
		.withIndex("by_kitId_and_submittedAt", (q) =>
			q.eq("kitId", rejection.kitId).gte("submittedAt", rejection.submittedAt)
		)) {
		if (review.appealOf === rejection._id && !review.calledOff) {
			return true;
		}
	}
	return false;
}

/**
 * The rejection its maker may appeal (#1245): the last decision on what they
 * sent, unless that was on an appeal itself, which is final, they already
 * appealed it, or it was about an earlier delisting. On the shelf it's about a version they still mean to send: once
 * they saved the kit back to what's listed there's nothing to ask for. Null too once the
 * version it was about is gone or has something that was taken down since, or the credit they agreed to was wiped with
 * their data: an approval would have none to show.
 */
export async function appealable(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<Doc<"kit_reviews"> | null> {
	const decided = kit.pendingReviewId ? null : await lastHere(ctx, kit);
	const last = (await beforeDelisting(ctx, kit, decided)) ? null : decided;
	const version = last && (await ctx.db.get("kit_versions", last.versionId));
	const open =
		last?.state === "rejected" &&
		version !== null &&
		!(await carriesTakenDown(ctx, kit, version)) &&
		last.appealOf === undefined &&
		last.credit !== undefined &&
		reviewedOn(last) === kit.shelf &&
		(kit.shelf !== "listed" || kit.pendingVersionId !== undefined) &&
		!(await appealedOnce(ctx, last));
	return open ? last : null;
}

/** What its maker is told of a review: never who decided. */
export const reviewNewsValidator = v.object({
	/** A rejection they appealed and then took back: that was their one appeal. */
	appealUsed: v.optional(v.literal(true)),
	/** A rejection they may still appeal (`kits.review.appeal`). */
	canAppeal: v.optional(v.literal(true)),
	note: v.optional(v.string()),
	reason: v.optional(reviewReasonValidator),
	/**
	 * `waiting`, `changes_asked` or `rejected` for a kit's first way onto the
	 * shelf; `update_…` for a new version of one that's on it; `appeal_waiting`
	 * and `appeal_rejected`; `content_changes_asked` when something it opens is
	 * gone; `link_rejected` when its link stays closed. More may come.
	 */
	state: v.string(),
});

const NOTICES = {
	content: {
		approved: null,
		changes_asked: "content_changes_asked",
		rejected: null,
	},
	first: {
		approved: "approved",
		changes_asked: "changes_asked",
		rejected: "rejected",
	},
	fix: {
		approved: "relisted",
		changes_asked: "changes_asked",
		rejected: "rejected",
	},
	link_fix: {
		approved: "relisted",
		changes_asked: "changes_asked",
		rejected: "link_rejected",
	},
	update: {
		approved: "update_approved",
		changes_asked: "update_changes_asked",
		rejected: "update_rejected",
	},
} as const satisfies Record<
	string,
	Record<string, ReviewNotice | StandingNotice | null>
>;

/** Which of the maker's notices a decision is; null when there's nothing to tell them. */
export function noticeOf(
	{ appealOf, kind }: Pick<Doc<"kit_reviews">, "appealOf" | "kind">,
	outcome: keyof typeof NOTICES.first
): ReviewNotice | StandingNotice | null {
	if (kind === "content_gone") {
		return NOTICES.content[outcome];
	}
	if (appealOf && outcome === "rejected") {
		return "appeal_rejected";
	}
	return NOTICES[kind ?? "first"][outcome];
}

function newsState(review: Doc<"kit_reviews">): string {
	const { appealOf, kind, state } = review;
	if (state === "waiting") {
		if (appealOf) {
			return "appeal_waiting";
		}
		return kind === "update" ? "update_waiting" : "waiting";
	}
	return state === "taken_back" ? state : (noticeOf(review, state) ?? state);
}

/**
 * The review the server opened, while it still asks its maker for something:
 * changes were asked for on the version that's listed, and what it was about
 * isn't back.
 */
async function contentAsked(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<Doc<"kit_reviews"> | null> {
	const review =
		kit.contentReviewId &&
		(await ctx.db.get("kit_reviews", kit.contentReviewId));
	if (
		review?.state !== "changes_asked" ||
		review.versionId !== kit.liveVersionId
	) {
		return null;
	}
	const version = await ctx.db.get("kit_versions", review.versionId);
	for (const item of version?.items ?? []) {
		if (!(await contentAvailable(ctx, item))) {
			return review;
		}
	}
	return null;
}

/** Whether a delisted kit's review was sent before it was, so about an earlier delisting. */
async function beforeDelisting(
	ctx: QueryCtx,
	{ delistingId }: Doc<"kits">,
	review: Doc<"kit_reviews"> | null
): Promise<boolean> {
	const delisting =
		delistingId && (await ctx.db.get("kit_delistings", delistingId));
	return delisting && review ? review.submittedAt < delisting.at : false;
}

/**
 * The review its maker still has something to hear of or do about: the one
 * that's waiting, else the last that didn't approve. On the shelf a decision on
 * an update counts only while they have a version that isn't live. Beside what's
 * asked about gone content the newest is the one, but for a rejection they may
 * still appeal: nowhere else offers that.
 */
export async function openReviewOf(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<Doc<"kit_reviews"> | null> {
	const latest = await latestReview(ctx, kit);
	if (kit.shelf !== "listed") {
		// One of another kind was about the kit where it was before: on the shelf,
		// or delisted another time.
		return latest?.state === "approved" ||
			(latest && reviewedOn(latest) !== kit.shelf) ||
			(await beforeDelisting(ctx, kit, latest))
			? null
			: latest;
	}
	if (latest?.state === "waiting") {
		return latest;
	}
	const own =
		latest && latest.state !== "approved" && kit.pendingVersionId
			? latest
			: null;
	if (own && (await appealable(ctx, kit))?._id === own._id) {
		return own;
	}
	const asked = await contentAsked(ctx, kit);
	return own && (own.decidedAt ?? 0) > (asked?.decidedAt ?? 0) ? own : asked;
}

/** What a kit's page tells its maker of `openReviewOf`. */
export async function reviewNews(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<Infer<typeof reviewNewsValidator> | null> {
	const review = await openReviewOf(ctx, kit);
	if (!review) {
		return null;
	}
	const { note, reason } = review;
	const canAppeal = (await appealable(ctx, kit))?._id === review._id;
	const appealUsed =
		review.state === "rejected" && (await appealedOnce(ctx, review));
	return {
		...(appealUsed ? { appealUsed: true as const } : {}),
		...(canAppeal ? { canAppeal: true as const } : {}),
		note,
		reason,
		state: newsState(review),
	};
}
