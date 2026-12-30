import type { Infer } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { forgetPreviewCredentials } from "../../lib/pushNotifications";
import { CHAT_RESTRICTION_DAYS as DAYS } from "../../lib/shared";
import { sanctionOn } from "./restrictions";
import type { restrictionLengthValidator } from "./validators";

/**
 * What staff, or two reports of someone upheld, stop them with (`docs/plan/chat-v1.md` §5.5). Each
 * restriction is a strike. A lifted one isn't: lifting it mostly says that it was wrong.
 */

type ProfileId = Id<"emotional_profiles">;
type Report = Doc<"moderation_reports">;

const DAY_MS = 24 * 60 * 60 * 1000;
export const LENGTH_MS: Record<
	Infer<typeof restrictionLengthValidator>,
	number
> = {
	day: DAYS.day * DAY_MS,
	month: DAYS.month * DAY_MS,
	week: DAYS.week * DAY_MS,
};
const AUTO_MS = LENGTH_MS.week;
const WITHIN_MS = 90 * DAY_MS;
/** More than staff uphold about one person in 90 days. */
const MOST_UPHELD = 200;
/** More than one person ever has. */
const MOST_ROWS = 100;

const newestOf = (ctx: QueryCtx, profileId: ProfileId) =>
	ctx.db
		.query("moderation_restrictions")
		.withIndex("by_profile_and_createdAt", (q) => q.eq("profileId", profileId))
		.order("desc");

/** By a member of staff, or with none by itself. */
interface Order {
	now: number;
	reportId: Id<"moderation_reports">;
	staffClerkUserId?: string;
}

/**
 * Stops them sending in any chat until then. It takes the place of one that was running, which ends
 * now and stays a strike: lifting this one then lets them send again.
 */
export async function restrict(
	ctx: MutationCtx,
	profileId: ProfileId,
	{ now, reportId, staffClerkUserId, until }: Order & { until: number }
): Promise<void> {
	for (const row of await newestOf(ctx, profileId).take(MOST_ROWS)) {
		if (
			row.kind === "restrict" &&
			row.liftedAt === undefined &&
			(row.until ?? 0) > now
		) {
			await ctx.db.patch("moderation_restrictions", row._id, {
				endsAt: now,
				until: now,
			});
		}
	}
	const restrictionId = await ctx.db.insert("moderation_restrictions", {
		by: staffClerkUserId ? "staff" : "auto",
		byClerkUserId: staffClerkUserId,
		createdAt: now,
		endsAt: until,
		kind: "restrict",
		profileId,
		reportId,
		until,
	});
	await ctx.scheduler.runAt(
		until,
		internal.chat.moderation.restrictionOver.mark,
		{ restrictionId }
	);
}

/** Takes chat off their account for good (`banRecord.ts` has what outlives it), and ends every chat they have (`xolacers/ban.ts`). */
export async function ban(
	ctx: MutationCtx,
	profileId: ProfileId,
	{ now, reportId, staffClerkUserId }: Order
): Promise<void> {
	await ctx.db.insert("moderation_restrictions", {
		by: "staff",
		byClerkUserId: staffClerkUserId,
		createdAt: now,
		endsAt: Number.POSITIVE_INFINITY,
		kind: "ban",
		profileId,
		reportId,
	});
	await forgetPreviewCredentials(ctx, profileId);
	await ctx.scheduler.runAfter(0, internal.xolacers.ban.endForBan, {
		profileId,
	});
}

/** Whether this one still stops them. */
export const isInForce = (
	{ endsAt, liftedAt }: Doc<"moderation_restrictions">,
	now: number
): boolean => liftedAt === undefined && (endsAt ?? 0) > now;

/**
 * What a report is of, as one thing that happened: a message, or a point in a chat, whoever
 * reported it and however often.
 */
const incidentOf = ({
	_id,
	conversationId,
	incident,
	itemId,
	latestItemId,
	reporterProfileId,
}: Report): string =>
	itemId ??
	latestItemId ??
	conversationId ??
	reporterProfileId ??
	incident ??
	_id;

/**
 * Until when upholding this report stops them by itself, as the second thing upheld about them in
 * 90 days. Null when it doesn't. The count starts afresh with each restriction, or every later
 * report would bring another. A worry about someone's safety never counts.
 */
export async function autoRestrictionBy(
	ctx: QueryCtx,
	report: Report,
	now: number
): Promise<number | null> {
	const { reason, subjectProfileId } = report;
	if (reason === "safety_concern") {
		return null;
	}
	const running = await sanctionOn(ctx, subjectProfileId, now);
	const until = now + AUTO_MS;
	if (running && (running.kind === "ban" || running.until >= until)) {
		return null;
	}
	const countsFrom = (await newestOf(ctx, subjectProfileId).first())?.createdAt;
	const upheld = ctx.db
		.query("moderation_reports")
		.withIndex("by_subject_status_and_resolvedAt", (q) =>
			q
				.eq("subjectProfileId", subjectProfileId)
				.eq("status", "actioned")
				.gt("resolvedAt", now - WITHIN_MS)
		)
		.order("desc");
	const counted = new Set<string>();
	const before = new Set<string>();
	let looked = 0;
	for await (const one of upheld) {
		if (one.reason === "safety_concern" || one._id === report._id) {
			continue;
		}
		const isAfter =
			countsFrom === undefined || (one.resolvedAt ?? 0) > countsFrom;
		(isAfter ? counted : before).add(incidentOf(one));
		looked += 1;
		if (looked === MOST_UPHELD) {
			break;
		}
	}
	const incident = incidentOf(report);
	if (counted.has(incident) || before.has(incident)) {
		return null;
	}
	return [...counted].some((one) => !before.has(one)) ? until : null;
}
