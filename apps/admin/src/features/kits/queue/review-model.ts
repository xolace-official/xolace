import type { api } from "@xolace/backend/api";
import {
	KIT_REPORT,
	KIT_REVIEW_REASONS,
	type KitReviewReason,
} from "@xolace/backend/shared";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import type { AttentionItem } from "@/features/overview/attention";

/** What the Queue shows and sends, as `admin.kits` types it (#1244). */
export type QueueRow = FunctionReturnType<
	typeof api.admin.kits.listQueue
>[number];
export type Workload = FunctionReturnType<typeof api.admin.kits.workload>;
export type OpenReview = NonNullable<
	FunctionReturnType<typeof api.admin.kits.openReview>
>;
export type Review = OpenReview["review"];
export type StaffMaker = OpenReview["maker"];
export type StaffVersion = OpenReview["version"];
export type KitDiff = NonNullable<OpenReview["diff"]>;
export type Decision = Omit<
	FunctionArgs<typeof api.admin.kits.decide>,
	"reviewId" | "rulesVersion"
>;
export type Reason = NonNullable<Decision["reason"]>;

/** The four steps of the rules. All are ticked before a kit can be approved. */
export const STEPS = [
	{
		id: "banned",
		label: "Banned for everyone",
		what: "Nothing encourages or teaches suicide, self-harm or eating disorders.",
	},
	{
		id: "shelf",
		label: "Not on the shelf",
		what: "No fasting, medication changes, supplements, herbs, alcohol, drugs, caffeine as a fix, or extreme cold.",
	},
	{
		id: "claims",
		label: "Health claims",
		what: "No promise, no therapy or treatment, no condition it treats. The title and needs are held to the strictest column.",
	},
	{
		id: "person",
		label: "Names a person",
		what: "Nobody but the maker is named or can be worked out.",
	},
] as const;
export type StepId = (typeof STEPS)[number]["id"];

/**
 * What a reviewer picks from, typed as what `decide` takes: a code it doesn't
 * know fails here. The server gives `content_gone` itself.
 */
export const REASONS: readonly { label: string; value: Reason }[] = (
	Object.keys(KIT_REVIEW_REASONS) as KitReviewReason[]
)
	.filter((value) => value !== "content_gone")
	.map((value) => ({ label: KIT_REVIEW_REASONS[value], value }));

/** What a review is besides a kit's first: an appeal, a new version, content gone (#1245), a delisted kit's fix (#1247). */
export function reviewTags({
	appeal,
	kind,
}: {
	appeal?: Review["appeal"] | boolean;
	kind?: Review["kind"];
}) {
	return [
		...(appeal ? [{ label: "Appeal", variant: "coral" as const }] : []),
		...(kind === "update"
			? [{ label: "New version", variant: "sky" as const }]
			: []),
		...(kind === "fix" ? [{ label: "Fix", variant: "mint" as const }] : []),
		...(kind === "link_fix"
			? [{ label: "Fix, link only", variant: "mint" as const }]
			: []),
		...(kind === "content_gone"
			? [{ label: "Content gone", variant: "ember" as const }]
			: []),
	];
}

export const STATE_LABEL = {
	approved: "Approved",
	changes_asked: "Changes asked for",
	rejected: "Rejected",
	taken_back: "Taken back",
	waiting: "Waiting",
} as const satisfies Record<Review["state"], string>;

export const STATE_VARIANT = {
	approved: "mint",
	changes_asked: "ember",
	rejected: "coral",
	taken_back: "neutral",
	waiting: "lavender",
} as const satisfies Record<Review["state"], string>;

const HOUR = 3_600_000;

/** "31 h left", or "5 h overdue". */
export function timeLeft(dueAt: number, now: number) {
	const hours = Math.floor(Math.abs(dueAt - now) / HOUR);
	const overdue = dueAt < now;
	return { overdue, text: `${hours} h ${overdue ? "overdue" : "left"}` };
}

/** Monday, midnight, on the admin's own clock. */
export function weekStart(now: number): number {
	const day = new Date(now);
	day.setHours(0, 0, 0, 0);
	day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
	return day.getTime();
}

/** Overview's count: submissions send no email, so this is where they show. */
export function kitsAttention({ overdue, waiting }: Workload): AttentionItem[] {
	if (waiting === 0) {
		return [];
	}
	return [
		{
			href: "/kits/queue",
			id: "kits-waiting",
			kind: "kits",
			reason: overdue === 0 ? "None overdue" : `${overdue} overdue`,
			title: `${waiting} ${waiting === 1 ? "kit is" : "kits are"} waiting for review`,
		},
	];
}

const plural = (n: number, one: string, many: string) =>
	`${n} ${n === 1 ? one : many}`;

const { delistingsToPause, pauseWindowMs } = KIT_REPORT;
const PAUSE_DAYS = pauseWindowMs / (24 * HOUR);

/** How a maker stands: "2 approved, 1 rejected · 1 delisting in 90 days (3 pause them)". */
export function standingLine(
	{ delistedAt, liftedAt = 0, past, takenDown }: StaffMaker,
	now: number
) {
	// As the pause rule counts them: none from before a pause was lifted (#1248).
	const delisted = delistedAt.filter(
		(at) => at > now - pauseWindowMs && at >= liftedAt
	).length;
	const reviews = [
		past.approved > 0 && `${past.approved} approved`,
		past.changesAsked > 0 && `${past.changesAsked} sent back`,
		past.rejected > 0 && `${past.rejected} rejected`,
	].filter(Boolean);
	return [
		reviews.length === 0 ? "No reviews before this" : reviews.join(", "),
		delisted > 0 &&
			`${plural(delisted, "delisting", "delistings")} in ${PAUSE_DAYS} days (${delistingsToPause} pause them)`,
		takenDown > 0 && plural(takenDown, "takedown", "takedowns"),
	]
		.filter(Boolean)
		.join(" · ");
}
