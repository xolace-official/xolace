import { ConvexError, type Infer } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { contentAvailable } from "../kits/content";
import { dropContentReview } from "../kits/goneContent";
import { reviewedOn } from "../kits/reviews";
import { markSent } from "../kits/share";
import type { ReviewOutcome, reviewReasonValidator } from "../kits/validators";
import { KIT_REVIEW } from "../lib/shared";

/** What a decision on a submission checks and writes (`./kits.ts` `decide`, #1244). */

export const refuse = (code: string, message: string) =>
	new ConvexError({ code, message });

/** What an approval needs still to be there; the kit it lists. */
async function approvable(
	ctx: QueryCtx,
	review: Doc<"kit_reviews">,
	kit: Doc<"kits">
): Promise<Doc<"kit_versions">> {
	const version = await ctx.db.get("kit_versions", review.versionId);
	if (!version || kit.shelf !== reviewedOn(review)) {
		throw refuse("review_closed", "This kit can't go on the shelf any more");
	}
	const { makerUserId } = review;
	const maker =
		makerUserId &&
		(await ctx.db
			.query("users")
			.withIndex("by_emotional_profile", (q) =>
				q.eq("emotionalProfileId", makerUserId)
			)
			.unique());
	if (makerUserId && maker?.accountStatus !== "active") {
		throw refuse("maker_gone", "This maker's account isn't active any more");
	}
	for (const item of version.items) {
		if (!(await contentAvailable(ctx, item))) {
			throw refuse(
				"content_unavailable",
				`"${item.name}" opens something that's gone. Ask for changes instead`
			);
		}
	}
	return version;
}

/**
 * Lists the version that was sent, whatever the kit has become since: it's now
 * the live one, anyone may hold it, and the credit is the one they agreed to.
 * A link that was open stays, and shows the full page. An update takes the place
 * of the version that was live, on its spot on the shelf, and is offered to
 * everyone who has the kit (`newerVersion`). What the maker saved after a version
 * that only an appeal got through waits to be sent, as any change to a listed
 * kit does (#1245).
 */
export async function listOnShelf(
	ctx: MutationCtx,
	review: Doc<"kit_reviews">,
	kit: Doc<"kits">,
	now: number
): Promise<void> {
	const version = await approvable(ctx, review, kit);
	const pieces = version.items.flatMap((item) =>
		item.kind === "piece" ? [item.contentKey] : []
	);
	const saved = kit.pendingVersionId ?? kit.liveVersionId;
	await markSent(ctx, version._id, now);
	await dropContentReview(ctx, kit);
	await ctx.db.patch("kits", kit._id, {
		agreedPieces: [...new Set([...(kit.agreedPieces ?? []), ...pieces])],
		coverKey: version.coverKey,
		credit: review.credit,
		listedAt: kit.shelf === "listed" ? kit.listedAt : now,
		liveVersionId: version._id,
		nothingLeft: undefined,
		pendingVersionId: saved === version._id ? undefined : saved,
		shelf: "listed",
		withdrawnAt: undefined,
	});
}

/** The reason and note as kept; refused when the maker would be left guessing. */
export function decisionOf(args: {
	note?: string;
	outcome: ReviewOutcome;
	reason?: Infer<typeof reviewReasonValidator>;
}): Pick<Doc<"kit_reviews">, "note" | "reason"> {
	const note = args.note?.trim() || undefined;
	if ((note?.length ?? 0) > KIT_REVIEW.noteMaxChars) {
		throw refuse("invalid_args", "The note is too long");
	}
	if (args.outcome === "approved") {
		return { note };
	}
	if (!args.reason) {
		throw refuse("reason_needed", "Pick a reason: the maker reads it");
	}
	if (args.reason === "something_else" && !note) {
		throw refuse("reason_needed", "Say what in the note: the maker reads it");
	}
	return { note, reason: args.reason };
}
