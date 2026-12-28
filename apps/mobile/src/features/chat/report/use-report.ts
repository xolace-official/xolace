import { api } from "@xolace/backend/api";
import { type ChatReportReason, ERROR_CODES } from "@xolace/backend/shared";
import { useAction } from "convex/react";
import { randomUUID } from "expo-crypto";
import { useNavigation, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/shared/toast";
import { useConnected } from "@/lib/connection/use-connection";
import {
	NEEDS_CONNECTION,
	useNeedsConnection,
} from "@/lib/connection/use-needs-connection";
import { convexErrorCode } from "@/lib/convex-error-code";
import type { Page } from "../asking/ask-model";
import { ASKING } from "../asking/copy";
import { keptIn } from "../asking/use-sheet";
import { ownerOf, useChatGeneration } from "../cache/chat-store";
import type { Thread } from "../chat-model";
import { COPY } from "../copy";
import type { TimelineItem } from "../item-text";
import { leave } from "../leave";
import { pathsIn, type ReportRoute } from "../paths";
import type { RequestRow } from "../requests/requests-model";
import { REPORT } from "./copy";
import type { ReportScreenData } from "./report-data";
import {
	askedOf,
	blockBody,
	isComplete,
	leftOf,
	type Reported,
	reasonsFor,
} from "./report-model";
import { useReported } from "./use-reported";

/** Why it can't be sent from here at all. */
type Refused = "gone" | "not held";

/** Not in one go with what it is about: the server has an action for each. */
function useTell() {
	const item = useAction(api.chat.reports.reportItem);
	const person = useAction(api.chat.reports.reportPerson);
	const asker = useAction(api.xolacers.beforeChat.reportAsker);
	const xolacer = useAction(api.xolacers.beforeChat.reportXolacer);
	return (
		{ conversationId, itemId, requestId, xolacerProfileId }: ReportRoute,
		said: {
			alsoBlock: boolean;
			clerkUserId: string;
			clientId: string;
			otherText?: string;
			reason: ChatReportReason;
		}
	) => {
		if (conversationId) {
			const chat = {
				...said,
				conversationId: conversationId as Thread["conversationId"],
			};
			return itemId
				? item({ ...chat, itemId: itemId as TimelineItem["itemId"] })
				: person(chat);
		}
		return requestId
			? asker({ ...said, requestId: requestId as RequestRow["id"] })
			: xolacer({
					...said,
					xolacerProfileId: xolacerProfileId as Page["xolacerProfileId"],
				});
	};
}

/** What is said in the sheet's place, once what it is about can't be found. */
function goneFrom({ requestId, xolacerProfileId }: ReportRoute) {
	if (requestId) {
		return COPY.requests.gone;
	}
	return xolacerProfileId ? ASKING.page.gone : { title: COPY.gone.left.title };
}

const refusedBy = (code: string | undefined): Refused | undefined => {
	switch (code) {
		case ERROR_CODES.chatMessageUnavailable:
		case ERROR_CODES.chatNotReportable:
			return "not held";
		case ERROR_CODES.chatNotFound:
		case ERROR_CODES.chatRequestGone:
			return "gone";
		default:
			return;
	}
};

function sayFailed(code: string | undefined) {
	if (code === ERROR_CODES.rateLimited) {
		toast(REPORT.tooMany.title, {
			description: REPORT.tooMany.body,
			variant: "danger",
		});
		return;
	}
	toast(REPORT.failed.title, {
		// A code is the server's no, which a better connection wouldn't change.
		description: code ? undefined : REPORT.failed.body,
		variant: "danger",
	});
}

/** Reporting someone: what the sheet asks, and what came of it. */
export function useReport(route: ReportRoute): ReportScreenData {
	const router = useRouter();
	const navigation = useNavigation();
	const mine = useChatGeneration();
	const connected = useConnected();
	const needs = useNeedsConnection();
	const found = useReported(route);
	const tell = useTell();
	/** They report the person, now that the message can't be. */
	const [ofPerson, setOfPerson] = useState(false);
	const [reason, setReason] = useState<ChatReportReason | undefined>(undefined);
	const [text, setText] = useState("");
	const [wantsBlock, setWantsBlock] = useState(false);
	/** Held as it was, for a block changes the chat before the answer comes. */
	const [sending, setSending] = useState<Reported | undefined>(undefined);
	const [refused, setRefused] = useState<Refused | undefined>(undefined);
	/** What it said as it went, which the chat no longer does once they are blocked. */
	const [sent, setSent] = useState<{
		blocked: boolean;
		concern: boolean;
	} | null>(null);
	/** From the first tap: a second can come before the button has drawn that one. */
	const busy = useRef(false);
	/** One for the same report sent again, so that it is one report. */
	const key = useRef({ id: "", of: "" });
	const isHere = useRef<boolean>(true);
	// biome-ignore lint/plugin/no-unreasoned-effect: remembers that the native sheet has gone, for an answer that comes after it.
	useEffect(() => {
		isHere.current = true;
		return () => {
			isHere.current = false;
		};
	}, []);

	const reported = sending ?? found;
	const itemId = ofPerson ? undefined : route.itemId;
	const alsoBlock = wantsBlock && reported?.blocked !== true;

	const close = () => {
		// A second tap comes while the sheet is on its way out.
		if (!navigation.isFocused()) {
			return;
		}
		if (!sent?.blocked || route.conversationId) {
			leave(router);
		} else if (route.requestId) {
			// The request went with the block, so there is nothing beneath to go back to.
			router.dismissTo("/connect");
		} else {
			router.dismissTo({ params: keptIn(route), pathname: "/xolacers" });
		}
	};

	const failed = (error: unknown) => {
		const code = convexErrorCode(error);
		const why = refusedBy(code);
		if (why && isHere.current) {
			setRefused(why);
		} else {
			sayFailed(code);
		}
	};

	const send = async () => {
		const clerkUserId = ownerOf(mine);
		if (
			!(clerkUserId && reported && isComplete(reason, text)) ||
			busy.current
		) {
			return;
		}
		if (!connected) {
			toast(NEEDS_CONNECTION);
			return;
		}
		const said = {
			alsoBlock,
			otherText: reason === "something_else" ? text.trim() : undefined,
			reason,
		};
		const of = JSON.stringify([said, itemId]);
		if (key.current.of !== of) {
			key.current = { id: randomUUID(), of };
		}
		busy.current = true;
		setSending(reported);
		try {
			await tell(
				{ ...route, itemId },
				{ ...said, clerkUserId, clientId: key.current.id }
			);
			if (ownerOf(mine) !== null) {
				setSent({ blocked: alsoBlock, concern: reason === "safety_concern" });
				if (!isHere.current) {
					toast(REPORT.sent.title);
				}
			}
		} catch (error) {
			if (ownerOf(mine) !== null) {
				failed(error);
			}
		}
		busy.current = false;
		setSending(undefined);
	};

	const stateNow = (): ReportScreenData["state"] => {
		if (sent) {
			return {
				body: sent.concern ? REPORT.sent.concern : REPORT.sent.body,
				phase: "sent",
			};
		}
		if (refused === "gone" || reported === null) {
			return { phase: "gone", ...goneFrom(route) };
		}
		if (!reported) {
			return { phase: "loading" };
		}
		const { blocked, name, place } = reported;
		if (refused === "not held") {
			return { name, phase: "not held" };
		}
		return {
			...askedOf(reported, itemId !== undefined),
			block: blocked
				? undefined
				: { body: blockBody(name, place), on: wantsBlock },
			canSend: isComplete(reason, text),
			left: leftOf(text),
			name,
			needs,
			phase: "asking",
			reason,
			reasons: reasonsFor(reported),
			sending: sending !== undefined,
			text,
		};
	};

	return {
		actions: {
			block: setWantsBlock,
			choose: setReason,
			close,
			openHelp: () => router.push(pathsIn(false).help),
			reportThem: () => {
				setOfPerson(true);
				setRefused(undefined);
			},
			send,
			write: setText,
		},
		state: stateNow(),
	};
}
