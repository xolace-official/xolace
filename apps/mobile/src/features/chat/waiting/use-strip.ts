import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { useIsFocused } from "expo-router/react-navigation";
import { useEffect, useRef, useState } from "react";
import { announce } from "@/lib/announce";
import { useConnected } from "@/lib/connection/use-connection";
import { ownerOf, useChatGeneration } from "../cache/chat-store";
import type { InboxRow } from "../chat-model";
import type { Requests } from "../requests/use-requests";
import { useInFront } from "../use-in-front";
import { readOut } from "./use-waiting";
import { type FromMe, newsOf, type StripRow, stripOf } from "./waiting-model";

/**
 * Tells a screen reader what became of a request. Once they are back, if something is over the
 * chats: Android can't queue it, so it would cut off a line read out in Help.
 */
function useNewsSaid(requests: FromMe | undefined, chats?: InboxRow[]) {
	const focused = useIsFocused();
	const heard = useRef<FromMe | undefined>(undefined);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the screen reader (VoiceOver, TalkBack) that a request was answered or ran out.
	useEffect(() => {
		if (!(focused && requests && chats)) {
			return;
		}
		const before = heard.current;
		heard.current = requests;
		const waits = new Set(requests.outgoing.map((one) => one.requestId));
		const unsaid = before && {
			...before,
			outgoing: before.outgoing.filter(
				({ requestId }) => waits.has(requestId) || !readOut.delete(requestId)
			),
		};
		const news = unsaid ? newsOf(unsaid, requests, chats) : [];
		if (news.length > 0) {
			// In one go: a second would cut off the first on Android.
			announce(news.join(" "), { queue: true });
		}
	}, [chats, focused, requests]);
}

/**
 * The strip over the chats: the requests they sent. An answer goes a day after it was first in
 * front of them here (`answersShown`), or once they open it, so none goes unread. `setShowing`:
 * whether the strip is on the screen. `chats` as the server has them.
 */
export function useStrip(
	requests: Requests | undefined,
	chats: InboxRow[] | undefined,
	needs: string | undefined
): { rows: StripRow[]; setShowing: (showing: boolean) => void } {
	const mine = useChatGeneration();
	const connected = useConnected();
	const inFront = useInFront();
	const tell = useMutation(api.xolacers.requests.answersShown);
	const [showing, setShowing] = useState(false);
	useNewsSaid(requests, chats);
	const rows = requests ? stripOf(requests, requests.now, needs) : [];
	const shown = new Set(
		requests?.answered.flatMap((one) => (one.shown ? [one.requestId] : []))
	);
	const key = rows
		.flatMap(({ id, kind }) =>
			kind === "waiting" || shown.has(id) ? [] : [id]
		)
		.join();
	const seen = connected && inFront && showing;
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the server (Convex) that an answer is in front of them, which starts its day.
	useEffect(() => {
		const clerkUserId = ownerOf(mine);
		if (seen && key && clerkUserId) {
			const requestIds = key.split(",") as StripRow["id"][];
			// Told again the next time it is in front of them.
			tell({ clerkUserId, requestIds }).catch(() => undefined);
		}
	}, [key, mine, seen, tell]);
	return { rows, setShowing };
}
