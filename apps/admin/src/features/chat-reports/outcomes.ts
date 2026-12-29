import type { api } from "@xolace/backend/api";
import { CHAT_RESTRICTION_DAYS } from "@xolace/backend/shared";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { errorMessage } from "@/features/content/run-action";
import { formatDateTime } from "@/features/credits/format";
import { OUTCOME_LABEL, type Report } from "./report-model";
import type { Said } from "./use-send";

type Decide = typeof api.admin.chatReports.decide;
export type Length = NonNullable<FunctionArgs<Decide>["length"]>;

const DAY_MS = 24 * 60 * 60 * 1000;
export const LENGTHS = ["day", "week", "month"] as const satisfies Length[];
export const LENGTH_LABEL = {
	day: "24 hours",
	month: "30 days",
	week: "7 days",
} as const satisfies Record<Length, string>;

export const lengthMs = (length: Length) =>
	CHAT_RESTRICTION_DAYS[length] * DAY_MS;

const DONE = {
	ban: "Banned from chat",
	dismiss: "Report dismissed",
	hide: "Report upheld",
	uphold: "Report upheld",
	warn: "Warned",
} as const;

/** How closing it went. Whoever comes second is told how it was closed. */
export function saidOf({
	action,
	at,
	changed,
	restrictedUntil,
}: FunctionReturnType<Decide>): Said {
	if (!changed) {
		return {
			description: `It was ${OUTCOME_LABEL[action].toLowerCase()} on ${formatDateTime(at)}. Nothing changed.`,
			kind: "info",
			title: "This was closed already",
		};
	}
	const until =
		restrictedUntil === undefined ? "" : formatDateTime(restrictedUntil);
	if (action === "restrict") {
		return { kind: "success", title: `Restricted until ${until}` };
	}
	return {
		...(until && {
			description: `They also can't send messages until ${until}.`,
		}),
		kind: "success",
		title: DONE[action],
	};
}

/** A change that didn't go through: why, in the server's words, or that it wasn't reached. */
export const notDone = (title: string, error: unknown): Said => ({
	description:
		error instanceof ConvexError
			? errorMessage(error)
			: "Check your connection and try again.",
	kind: "error",
	title,
});

/** Lifted ones are no strikes, and a ban is more than one. */
export function strikesOf({ restrictions }: Pick<Report, "restrictions">) {
	const strikes = restrictions.filter(
		({ kind, liftedAt }) => kind === "restrict" && liftedAt === undefined
	);
	const [last] = strikes;
	if (!last) {
		return "No strikes";
	}
	const date = formatDateTime(last.createdAt);
	return strikes.length === 1
		? `1 strike, ${date}`
		: `${strikes.length} strikes, the last ${date}`;
}

/** How it was closed, with for how long. */
export function outcomeOf({
	_id,
	action,
	restrictions,
}: Pick<Report, "_id" | "action" | "restrictions">) {
	if (!action) {
		return;
	}
	const given = restrictions.find(
		({ by, reportId }) => by === "staff" && reportId === _id
	);
	const length =
		action === "restrict" && given?.until !== undefined
			? LENGTHS.find(
					(one) => lengthMs(one) === (given.until ?? 0) - given.createdAt
				)
			: undefined;
	return length
		? `${OUTCOME_LABEL[action]} for ${LENGTH_LABEL[length]}`
		: OUTCOME_LABEL[action];
}
