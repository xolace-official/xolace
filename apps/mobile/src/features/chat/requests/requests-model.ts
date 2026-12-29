import type { api } from "@xolace/backend/api";
import { ERROR_CODES } from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { HOUR_MS, MINUTE_MS } from "@/lib/convex/use-query-now";
import { convexErrorCode } from "@/lib/convex-error-code";
import { COPY } from "../copy";
import { reasonText, refusalOf } from "../thread/refusal";

export type Incoming = FunctionReturnType<
	typeof api.xolacers.requests.requests
>["incoming"][number];

export interface RequestRow {
	/** They have a chat already. */
	again: boolean;
	avatarUrl?: string;
	/** Where they came from. */
	from: string;
	id: Incoming["requestId"];
	left: { spoken: string; text: string };
	name: string;
}

function leftOf(ms: number): RequestRow["left"] {
	const { hours, minutes, soon } = COPY.requests.left;
	if (ms >= HOUR_MS) {
		return hours(Math.floor(ms / HOUR_MS));
	}
	return ms >= MINUTE_MS ? minutes(Math.floor(ms / MINUTE_MS)) : soon;
}

/**
 * The requests waiting, the first to lapse first: every one the server has. This phone's clock
 * only says how long is left. It can run hours fast, so it never takes one away: the
 * server leaves out those that have lapsed.
 */
export const requestsWaiting = (
	incoming: Incoming[],
	now: number
): RequestRow[] =>
	incoming.map((request) => ({
		again: request.talkedBefore,
		avatarUrl: request.avatarUrl,
		from: COPY.requests.from[request.origin],
		id: request.requestId,
		left: leftOf(request.requestExpiresAt - now),
		name: request.name,
	}));

/** What a screen reader says of one in the list. */
export const spokenRequest = ({ from, left, name }: RequestRow) =>
	[name, COPY.requests.status, from, left.spoken].join(". ");

/** What the refusal says is the most, when it is of a limit. */
const maxIn = (error: unknown): number =>
	(error instanceof ConvexError && (error.data as { max?: number }).max) || 0;

/** Why the server didn't take an answer, where trying again won't change it at once. */
export function whyNot(error: unknown): string {
	const { failed } = COPY.requests;
	switch (convexErrorCode(error)) {
		case ERROR_CODES.chatXolacerFull:
			return failed.xolacerFull(maxIn(error));
		case ERROR_CODES.chatSeekerLimit:
			return failed.seekerFull;
		case "age_restricted":
			return failed.adultsOnly;
		case ERROR_CODES.chatBanned:
		case ERROR_CODES.chatRestricted:
			return reasonText(refusalOf(error));
		default:
			return failed.other;
	}
}
