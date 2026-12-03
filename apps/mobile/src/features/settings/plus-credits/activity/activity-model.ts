import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { dayFormat } from "../../day-format";
import { PLUS_CREDITS_COPY as C } from "../copy";
import { talkMinutes } from "../plus-credits-model";

/** One entry of `credits.activity.mine`: signed credits, newest first. */
export type ActivityEntry = FunctionReturnType<
	typeof api.credits.activity.mine
>[number];

export type ActivityRow = {
	id: string;
	label: string;
	/** The talk minutes it moved; null for a talk in progress, a refill down or a piece. */
	minutes: string | null;
	/** The piece a "Made a piece" row opens (#997). */
	pieceId?: string;
	when: string;
	a11y: string;
};

export type ActivityView =
	| { kind: "loading" }
	| { kind: "empty"; line: string }
	| { kind: "list"; rows: ActivityRow[] };

const { kind: K } = C.activity;

/**
 * "Talk · −540", "Pack · +1,200", "Monthly refill"… A kind a newer server
 * sends (the query says kinds may grow) reads as an adjustment.
 */
export function activityLabel({ kind, credits, pending }: ActivityEntry) {
	switch (kind) {
		case "talk":
			return pending ? K.talkPending : K.talk(credits);
		case "piece":
			return pending ? K.piecePending : K.piece(credits);
		case "refill":
			return K.refill;
		case "goodwill":
		case "pack":
		case "packRefund":
		case "plusEnded":
		case "plusStarted":
			return K[kind](credits);
		default:
			return K.other(credits);
	}
}

/**
 * The talk minutes an entry moved. None for a talk in progress, nor for a
 * refill that took allotted credits down (above a lowered allotment), so
 * it never reads like minutes gained, nor for a piece, which isn't talk.
 */
function minutesOf({ kind, credits, pending }: ActivityEntry): string | null {
	if (pending || kind === "piece" || (kind === "refill" && credits < 0)) {
		return null;
	}
	return talkMinutes(Math.abs(credits));
}

/**
 * Recent activity: loading until the query answers, a line when there is
 * none, else one row per entry with its talk minutes and the day it
 * happened, in `timeZone` (the device's by default).
 */
export function activityView(
	entries: readonly ActivityEntry[] | undefined,
	timeZone?: string
): ActivityView {
	if (!entries) {
		return { kind: "loading" };
	}
	if (entries.length === 0) {
		return { kind: "empty", line: C.activity.empty };
	}
	const day = dayFormat("short", timeZone);
	return {
		kind: "list",
		rows: entries.map((e) => {
			const label = activityLabel(e);
			const minutes = minutesOf(e);
			const when = day.format(e.at);
			return {
				a11y: [label, minutes, when].filter(Boolean).join(", "),
				id: e.id,
				label,
				minutes,
				pieceId: e.pieceId,
				when,
			};
		}),
	};
}
