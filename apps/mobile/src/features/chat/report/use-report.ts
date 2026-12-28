import { type ChatReportReason, ERROR_CODES } from "@xolace/backend/shared";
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
import { keptIn } from "../asking/use-sheet";
import { ownerOf, useChatGeneration } from "../cache/chat-store";
import { leave } from "../leave";
import { pathsIn, type ReportRoute } from "../paths";
import { reportedNow } from "../rating/use-rises";
import { REPORT } from "./copy";
import type { ReportScreenData } from "./report-data";
import {
	askedOf,
	blockBody,
	goneFrom,
	isComplete,
	leftOf,
	type Refused,
	type Reported,
	reasonsFor,
	refusedBy,
} from "./report-model";
import { useReported } from "./use-reported";
import { useTell } from "./use-tell";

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

	const chat = route.conversationId ?? "";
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
		// Not `alsoBlock`, which turns off by itself once a try whose answer was lost has blocked them.
		const of = JSON.stringify([
			said.reason,
			said.otherText,
			wantsBlock,
			itemId,
		]);
		if (key.current.of !== of) {
			key.current = { id: randomUUID(), of };
		}
		busy.current = true;
		reportedNow.add(chat);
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
		reportedNow.delete(chat);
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
