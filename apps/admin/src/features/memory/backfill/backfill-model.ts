import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";

import { formatUsd } from "@/features/credits/format";

// The memory backfill (#1086) as staff read it: states, scope and the
// refusals the backend sends, in plain words.

/** One run as `backfill` and `recentBackfills` return it. */
export type BackfillRun = FunctionReturnType<
	typeof api.admin.memoryBackfill.recentBackfills
>[number];
export type BackfillState = BackfillRun["state"];

export const STATE_LABEL: Record<BackfillState, string> = {
	counting: "Counting",
	done: "Done",
	finding: "Finding users",
	paused: "Paused",
	ready: "Ready to start",
	running: "Running",
	stalled: "Stalled",
};

export const STATE_TONE: Record<
	BackfillState,
	"coral" | "lavender" | "mint" | "neutral" | "sky"
> = {
	counting: "sky",
	done: "neutral",
	finding: "sky",
	paused: "neutral",
	ready: "lavender",
	running: "mint",
	stalled: "coral",
};

export const STATE_NOTE: Record<BackfillState, string> = {
	counting:
		"Counting each user's sessions and estimating the cost. Nothing is spent.",
	done: "Finished. What it spent shows as Backfill on the memory cost screen.",
	finding:
		"Finding everyone with a session in the last 90 days. Nothing is spent.",
	paused:
		"Paused after the step in hand. Resume goes on where each user was left.",
	ready:
		"Counted. Check its size and estimated cost, then start it. Nothing has been spent yet.",
	running:
		"Reading sessions at low priority, one user at a time. This spends money.",
	stalled:
		"A step failed after its retries, so the run stopped. Resume to try again, or skip the failing user.",
};

/** Still finding or counting: its size and estimate aren't final. */
export const isCounting = (state: BackfillState) =>
	state === "finding" || state === "counting";

/** Which buttons apply to a run: a ready run with nothing to read can't start. */
export function allowedActions({
	sessions,
	state,
}: Pick<BackfillRun, "sessions" | "state">) {
	return {
		pause: state === "running",
		resume: state === "paused" || state === "stalled",
		skipUser: state === "stalled",
		start: state === "ready" && sessions > 0,
	};
}

/** Counted, and found nothing the backfill would read. */
export const isEmpty = ({
	sessions,
	state,
}: Pick<BackfillRun, "sessions" | "state">) =>
	state === "ready" && sessions === 0;

export const scopeLabel = (run: Pick<BackfillRun, "scope">) =>
	run.scope === "active" ? "Everyone active" : "Named users";

/** A plan reads the last 90 days, or (named users only) all of it. */
export const periodLabel = (run: Pick<BackfillRun, "since">) =>
	run.since === 0 ? "Full history" : "Last 90 days";

const COUNT = new Intl.NumberFormat("en-US");
const CENT = 0.01;

export const formatCount = (n: number) => COUNT.format(n);

/** "3 users", "1 session". */
export const countOf = (n: number, noun: string) =>
	`${COUNT.format(n)} ${noun}${n === 1 ? "" : "s"}`;

/** An estimate in dollars; a run of one or two users can cost under a cent. */
export const formatEstimate = (dollars: number) =>
	dollars > 0 && dollars < CENT ? "under $0.01" : formatUsd(dollars);

const SEPARATORS = /[\s,;]+/;

/** Clerk user ids pasted one a line, or split by commas or spaces; once each. */
export function parseClerkIds(text: string): string[] {
	return [...new Set(text.split(SEPARATORS).filter((id) => id !== ""))];
}

/** A refusal from the backend: what happened in plain words, and its code. */
export interface Refusal {
	code?: string;
	text: string;
}

const REFUSALS: Record<string, string> = {
	backfill_not_found: "That run doesn't exist on this deployment.",
	backfill_running:
		"Another run is already running, and only one runs at a time. Pause it first.",
	backfill_state:
		"This run can't do that in the state it's in now. The page shows its current state.",
	forbidden: "Your account isn't an admin, so the backend refused.",
	not_authenticated: "You're signed out. Sign in again, then retry.",
	user_not_found:
		"None of the ids matched a user on this deployment. Check them in the Clerk dashboard.",
};

/** What the backend refused, from its `ConvexError({ code, message })`. */
export function refusalOf(error: unknown): Refusal {
	if (!(error instanceof ConvexError)) {
		return {
			text: "Something went wrong. Nothing changed; try again in a moment.",
		};
	}
	const data: unknown = error.data;
	if (typeof data === "string") {
		return { text: data };
	}
	const code =
		typeof data === "object" && data !== null && "code" in data
			? String(data.code)
			: undefined;
	const message =
		typeof data === "object" && data !== null && "message" in data
			? String(data.message)
			: undefined;
	const known = code === undefined ? undefined : REFUSALS[code];
	const text = known ?? message ?? "The backend refused.";
	return code ? { code, text } : { text };
}
