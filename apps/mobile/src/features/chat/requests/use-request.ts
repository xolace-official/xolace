import { api } from "@xolace/backend/api";
import { ERROR_CODES } from "@xolace/backend/shared";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useNavigation, useRouter } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { useEffect, useRef, useState } from "react";
import { Alert } from "react-native";
import { toast } from "@/components/shared/toast";
import { announce } from "@/lib/announce";
import { useConnected } from "@/lib/connection/use-connection";
import {
	NEEDS_CONNECTION,
	useNeedsConnection,
} from "@/lib/connection/use-needs-connection";
import { MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { convexErrorCode } from "@/lib/convex-error-code";
import { ownerOf, useChatGeneration } from "../cache/chat-store";
import { COPY } from "../copy";
import type { RequestScreenData } from "./request-data";
import { type RequestRow, whyNot } from "./requests-model";
import { useRequestsWaiting } from "./use-requests-waiting";

type Answer = "accept" | "decline";

/** What the refusal says is the most, when it is of a limit. */
const maxIn = (error: unknown): number =>
	(error instanceof ConvexError && (error.data as { max?: number }).max) || 0;

/**
 * Tells a screen reader that the request is gone. Once they are back, if something is over the
 * card: Android can't queue it, so it would cut off a line read out in Help.
 */
function useGoneSaid(gone: boolean) {
	const focused = useIsFocused();
	const said = useRef(false);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the screen reader (VoiceOver, TalkBack) that what it was reading is gone.
	useEffect(() => {
		if (!gone) {
			said.current = false;
		} else if (focused && !said.current) {
			said.current = true;
			const { body, title } = COPY.requests.gone;
			announce(`${title}. ${body}`, { queue: true });
		}
	}, [focused, gone]);
}

/** One request to a Xolacer, to answer. */
export function useRequest(requestId: string): RequestScreenData {
	const router = useRouter();
	const navigation = useNavigation();
	const mine = useChatGeneration();
	const connected = useConnected();
	/** As it is now, for the question that Not now asks, which they answer later. */
	const connectedNow = useRef(connected);
	// biome-ignore lint/plugin/no-unreasoned-effect: keeps the connection for the alert's button, which has the values from when it was asked.
	useEffect(() => {
		connectedNow.current = connected;
	}, [connected]);
	const needs = useNeedsConnection();
	const status = useQuery(api.chat.reads.status, {});
	const requests = useRequestsWaiting(status?.live, useQueryNow(MINUTE_MS));
	const takeOn = useMutation(api.xolacers.requests.accept);
	const turnDown = useMutation(api.xolacers.requests.decline);
	/** Held as it was: the server's answer takes it out of `requests` before they have left. */
	const [answering, setAnswering] = useState<{
		answer: Answer;
		request: RequestRow;
	} | null>(null);
	/** From the first tap: a second can come before the card has drawn that one. */
	const busy = useRef(false);
	const [gone, setGone] = useState(false);

	const waiting = requests?.find(({ id }) => id === requestId);
	const request = answering?.request ?? (gone ? undefined : waiting);

	const isGone = !request && (requests !== undefined || status?.live === false);
	useGoneSaid(isGone);

	const close = () => {
		if (router.canGoBack()) {
			router.back();
		} else {
			router.dismissTo("/connect");
		}
	};

	const answer = async (
		which: Answer,
		tell: (args: {
			clerkUserId: string;
			requestId: RequestRow["id"];
		}) => Promise<() => void>
	) => {
		const clerkUserId = ownerOf(mine);
		if (!(clerkUserId && request) || busy.current) {
			return;
		}
		if (!connectedNow.current) {
			// Convex would hold it, and answer whenever the phone is back.
			toast(NEEDS_CONNECTION);
			return;
		}
		busy.current = true;
		setAnswering({ answer: which, request });
		try {
			const leave = await tell({ clerkUserId, requestId: request.id });
			if (navigation.isFocused()) {
				leave();
			} else {
				// Something has opened over the card, which has nothing left to ask once they are back.
				setGone(true);
				setAnswering(null);
			}
		} catch (error) {
			busy.current = false;
			setAnswering(null);
			const code = convexErrorCode(error);
			if (code === ERROR_CODES.chatRequestGone) {
				setGone(true);
				return;
			}
			toast(COPY.requests.failed[which], {
				description: whyNot(code, maxIn(error)),
				variant: "danger",
			});
		}
	};

	const accept = () =>
		answer("accept", async (args) => {
			const conversationId = await takeOn(args);
			const chat = {
				params: { conversationId },
				pathname: "/chat/[conversationId]",
			} as const;
			// In the card's place, so that Back leads to Connect.
			return () => {
				if (router.canGoBack()) {
					router.dismissTo(chat);
				} else {
					// A link opened the card, with nothing beneath it.
					router.dismissTo("/connect");
					router.push(chat);
				}
			};
		});
	const decline = () =>
		answer("decline", async (args) => {
			await turnDown(args);
			return close;
		});

	return {
		actions: {
			accept,
			close,
			decline: () => {
				const { body, cancel, decline: confirm, title } = COPY.requests.confirm;
				if (request) {
					Alert.alert(title, body(request.name), [
						{ style: "cancel", text: cancel },
						{ onPress: decline, style: "destructive", text: confirm },
					]);
				}
			},
		},
		state: request
			? {
					answering: answering?.answer,
					needs,
					phase: "ready",
					request,
				}
			: { phase: isGone ? "gone" : "loading" },
	};
}
