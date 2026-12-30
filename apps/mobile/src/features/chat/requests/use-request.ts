import { api } from "@xolace/backend/api";
import { ERROR_CODES } from "@xolace/backend/shared";
import { useMutation, useQuery } from "convex/react";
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
import { convexErrorCode } from "@/lib/convex-error-code";
import { ownerOf, useChatGeneration } from "../cache/chat-store";
import { isOn, offOf } from "../chat-model";
import { COPY } from "../copy";
import { leave } from "../leave";
import { pathsIn, reportHref } from "../paths";
import { blockBody } from "../report/report-model";
import { emailSupport } from "../use-support";
import type { RequestScreenData } from "./request-data";
import { type RequestRow, requestsWaiting, whyNot } from "./requests-model";
import { useRequests } from "./use-requests";

type Answer = "accept" | "block" | "decline";

const failedTo: Record<Answer, string> = {
	accept: COPY.requests.failed.accept,
	block: COPY.settings.failed.title,
	decline: COPY.requests.failed.decline,
};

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
	const answered = useRequests(isOn(status));
	const requests = answered && requestsWaiting(answered.incoming, answered.now);
	const takeOn = useMutation(api.xolacers.requests.accept);
	const turnDown = useMutation(api.xolacers.requests.decline);
	const blockAsker = useMutation(api.xolacers.beforeChat.blockAsker);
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

	const off = offOf(status);
	const banned = off?.phase === "banned" ? off : undefined;
	const isGone =
		!(request || banned) && (answered?.fresh === true || off !== undefined);
	useGoneSaid(isGone);

	const close = () => leave(router);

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
		// A ban can come before the answer, and be lifted with the card still open.
		const settled = () => {
			busy.current = false;
			setAnswering(null);
		};
		busy.current = true;
		setAnswering({ answer: which, request });
		try {
			const go = await tell({ clerkUserId, requestId: request.id });
			if (ownerOf(mine) === null) {
				settled();
				return;
			}
			if (navigation.isFocused()) {
				go();
			} else {
				// Something has opened over the card, which has nothing left to ask once they are back.
				setGone(true);
				setAnswering(null);
			}
		} catch (error) {
			settled();
			if (ownerOf(mine) === null) {
				return;
			}
			if (convexErrorCode(error) === ERROR_CODES.chatRequestGone) {
				setGone(true);
				return;
			}
			toast(failedTo[which], {
				description: whyNot(error),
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
	const block = (name: string) =>
		answer("block", async (args) => {
			await blockAsker(args);
			if (ownerOf(mine) !== null) {
				toast(COPY.composer.blocked(name));
			}
			return close;
		});
	/** Asks first. */
	const sure = (
		words: { body: string; cancel: string; confirm: string; title: string },
		does: () => void
	) =>
		Alert.alert(words.title, words.body, [
			{ style: "cancel", text: words.cancel },
			{ onPress: does, style: "destructive", text: words.confirm },
		]);

	return {
		actions: {
			accept,
			block: () => {
				if (request) {
					const { name } = request;
					sure(
						{
							...COPY.block,
							body: blockBody(name, { in: "request" }),
							title: COPY.block.title(name),
						},
						() => block(name)
					);
				}
			},
			close,
			decline: () => {
				const { body, decline: confirm, ...words } = COPY.requests.confirm;
				if (request) {
					sure({ ...words, body: body(request.name), confirm }, decline);
				}
			},
			emailSupport,
			openHelp: () => router.push(pathsIn(false).help),
			report: () => {
				if (navigation.isFocused()) {
					router.push(reportHref({ requestId }));
				}
			},
		},
		state:
			banned ??
			(request
				? {
						answering: answering?.answer,
						needs,
						phase: "ready",
						request,
					}
				: { phase: isGone ? "gone" : "loading" }),
	};
}
