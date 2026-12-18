import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { dayFormat } from "../../day-format";
import { PLUS_CREDITS_COPY as C } from "../copy";

/** One entry of `credits.activity.mine`: signed credits, newest first. */
export type ActivityEntry = FunctionReturnType<
	typeof api.credits.activity.mine
>[number];

export interface ActivityRow {
	a11y: string;
	/**
	 * A talk's length, or what the credits it added buy; null for a talk in
	 * progress, a refill down or a piece (its label has its credits).
	 */
	detail: string | null;
	id: string;
	label: string;
	/** The piece a "Made a piece" row opens (#997). */
	pieceId?: string;
	when: string;
}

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
		case "gift":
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
 * An entry's second line: how long a talk ran, or what the credits an entry
 * moved buy in talk and music. None for a talk in progress, nor for a refill
 * that took allotted credits down (above a lowered allotment), so it never
 * reads like credits gained, nor for a piece, whose label says it all.
 */
function detailOf({ kind, credits, pending }: ActivityEntry): string | null {
	if (pending || kind === "piece" || (kind === "refill" && credits < 0)) {
		return null;
	}
	const moved = Math.abs(credits);
	return kind === "talk" ? C.activity.talkLength(moved) : C.buys(moved);
}

/**
 * Recent activity: loading until the query answers, a line when there is
 * none, else one row per entry with its detail and the day it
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
			const detail = detailOf(e);
			const when = day.format(e.at);
			return {
				a11y: [label, detail, when].filter(Boolean).join(", "),
				detail,
				id: e.id,
				label,
				pieceId: e.pieceId,
				when,
			};
		}),
	};
}
