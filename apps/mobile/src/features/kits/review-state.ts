import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { KIT_SUBMIT } from "./submit/copy";

type ReviewRead = NonNullable<
	Exclude<
		FunctionReturnType<typeof api.kits.page.get>,
		{ kind: "closed" }
	>["review"]
>;

const REVIEW_STATES = [
	"waiting",
	"changes_asked",
	"rejected",
	"update_waiting",
	"update_changes_asked",
	"update_rejected",
	"appeal_waiting",
	"appeal_rejected",
	"content_changes_asked",
	"link_rejected",
] as const;
/** Where a kit of theirs stands with the team, and why. */
export interface KitReview extends Omit<ReviewRead, "state"> {
	state: (typeof REVIEW_STATES)[number];
}

/** The review to show; null for none, or a state this build doesn't know. */
export function reviewShown(review: ReviewRead | undefined): KitReview | null {
	const state = REVIEW_STATES.find((known) => known === review?.state);
	return review && state ? { ...review, state } : null;
}

/** Whether it's with the team now: all they can do is take it back. */
export const inReview = ({ state }: KitReview): boolean =>
	["waiting", "update_waiting", "appeal_waiting"].includes(state);

/** What a review says beneath its title: on a closed kit, not that the version before is still up. */
export function reviewBody({ state }: KitReview, nothingLeft: boolean): string {
	const closed: Partial<Record<KitReview["state"], string>> =
		KIT_SUBMIT.nothingLeft.review;
	return (
		(nothingLeft ? closed[state] : undefined) ?? KIT_SUBMIT.review[state].body
	);
}
