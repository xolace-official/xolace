import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { MINUTE_MS } from "@/lib/convex/use-query-now";
import { leftOf } from "../asking/ask-model";
import type { InboxRow } from "../chat-model";
import { WAITING } from "./copy";

/** The requests this person sent: those that wait, and those with an answer they haven't seen. */
export type FromMe = Pick<
	FunctionReturnType<typeof api.xolacers.requests.requests>,
	"answered" | "outgoing"
>;
type Waiting = FromMe["outgoing"][number];
type Answered = FromMe["answered"][number];

export interface StripRow {
	avatarUrl?: string;
	/** Whether the Xolacer's page is there to open. */
	canOpen: boolean;
	id: Waiting["requestId"];
	kind: "waiting" | Answered["answer"];
	/** How much of the 48 hours is left, from 1 down to 0. Only while it waits. */
	left?: number;
	line: string;
	name: string;
	profileId: Waiting["xolacerProfileId"];
	/** The row in a screen reader's words, which are also the ring's. */
	spoken: string;
	title: string;
}

/** Where a request's sheet leads: that Xolacer's page, or everyone else. */
export type Way = "others" | "page";

/** More would push the chats out of sight. The rest come up as these go. */
const MOST_ANSWERS = 2;

function timeLeft(ms: number, needs: string | undefined) {
	const text = WAITING.waiting;
	if (ms <= 0 && needs) {
		return { line: needs, spoken: needs };
	}
	if (ms < MINUTE_MS) {
		return { line: text.soon, spoken: text.soon };
	}
	const left = leftOf(ms);
	return { line: text.left(left.text), spoken: text.spoken(left.spoken) };
}

function waitingRow(
	{
		avatarUrl,
		name,
		requestExpiresAt,
		requestId,
		requestedAt,
		xolacerProfileId,
	}: Waiting,
	now: number,
	needs?: string
): StripRow {
	const ms = requestExpiresAt - now;
	const { line, spoken } = timeLeft(ms, needs);
	const title = WAITING.waiting.title(name);
	return {
		avatarUrl,
		canOpen: true,
		id: requestId,
		kind: "waiting",
		left: Math.min(1, Math.max(0, ms / (requestExpiresAt - requestedAt))),
		line,
		name,
		profileId: xolacerProfileId,
		spoken: `${title}. ${spoken}.`,
		title,
	};
}

function answerRow({
	answer,
	avatarUrl,
	canOpen,
	name,
	requestId,
	xolacerProfileId,
}: Answered): StripRow {
	const { line, title: titleOf } = WAITING[answer];
	const title = titleOf(name);
	return {
		avatarUrl,
		canOpen,
		id: requestId,
		kind: answer,
		line,
		name,
		profileId: xolacerProfileId,
		spoken: `${title}. ${line}`,
		title,
	};
}

/**
 * The rows over the chats: what was answered, then what waits, the first to run out first. `now`:
 * the server's. `needs`: Xolace can't be reached, so nobody knows about one whose time has gone.
 */
export const stripOf = (
	{ answered, outgoing }: FromMe,
	now: number,
	needs?: string
): StripRow[] => [
	...answered.slice(0, MOST_ANSWERS).map(answerRow),
	...[...outgoing]
		.sort((a, b) => a.requestExpiresAt - b.requestExpiresAt)
		.map((request) => waitingRow(request, now, needs)),
];

/** The row of one of them, however many others were answered. */
export function rowOf(
	{ answered, outgoing }: FromMe,
	id: string,
	now: number,
	needs?: string
): StripRow | undefined {
	const answer = answered.find(({ requestId }) => requestId === id);
	const waits = outgoing.find(({ requestId }) => requestId === id);
	if (waits) {
		return waitingRow(waits, now, needs);
	}
	return answer && answerRow(answer);
}

/** As many as the server lets wait at once: nobody else can be asked. */
const MOST_WAITING = 2;

/** What a row opens, while `waiting` of their requests wait. */
export function sheetOf(
	{ canOpen, kind, name }: StripRow,
	waiting: number
): { body: string; title: string; ways: Way[] } {
	if (kind === "waiting") {
		return {
			body: WAITING.waiting.sheet,
			title: WAITING.waiting.sheetTitle(name),
			ways: waiting < MOST_WAITING ? ["others"] : [],
		};
	}
	if (kind === "declined") {
		return {
			body: WAITING.declined.sheet,
			title: WAITING.declined.title(name),
			ways: ["others"],
		};
	}
	return {
		body: WAITING.expired.sheet(name),
		title: WAITING.expired.title(name),
		ways: canOpen ? ["page", "others"] : ["others"],
	};
}

/** What became of the requests that waited `before`, for a screen reader. */
export const newsOf = (
	before: FromMe,
	after: FromMe,
	chats: InboxRow[]
): string[] =>
	before.outgoing
		.filter(
			({ requestId }) =>
				!after.outgoing.some((waits) => waits.requestId === requestId)
		)
		.flatMap(({ name, requestId }) => {
			const answer = after.answered.find((one) => one.requestId === requestId);
			if (answer) {
				return [`${WAITING[answer.answer].title(name)}.`];
			}
			const accepted = chats.some(
				({ counterpart, status }) =>
					status === "open" && counterpart?.nameShown === name
			);
			return accepted ? [WAITING.accepted(name)] : [];
		});
