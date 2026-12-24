import type { api } from "@xolace/backend/api";
import type { FunctionArgs, FunctionReturnType } from "convex/server";

/** What Watch shows, as `admin.kitWatch` sends it (#1255). */
export type WatchRow = FunctionReturnType<
	typeof api.admin.kitWatch.list
>["page"][number];
export type WatchKind = FunctionArgs<typeof api.admin.kitWatch.list>["kind"];
export type RowOf<K extends WatchKind> = Extract<WatchRow, { kind: K }>;
export type CrisisRow = RowOf<"crisis">;

export const MOMENT_LABEL = {
	event_check_in: "Checking in about an event",
	moment_check_in: "Checking in about a moment",
	next_step: "After a check-in",
	solo_path: "After a session",
} as const satisfies Record<CrisisRow["moment"], string>;

/** "Under 6 hours after the offer": only ever this close to when it was. */
export function betweenLabel({
	crisisFirst,
	gap,
}: Pick<CrisisRow, "crisisFirst" | "gap">): string {
	const side = crisisFirst ? "before" : "after";
	switch (gap) {
		case "same_session":
			return `Same session, ${side} the offer`;
		case "under_6h":
			return `Under 6 hours ${side} the offer`;
		default:
			return `6 to 24 hours ${side} the offer`;
	}
}
