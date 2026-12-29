import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { useEffect } from "react";
import { useConnected } from "@/lib/connection/use-connection";
import { useChatGeneration } from "../cache/chat-store";
import { isUnsettled } from "../outbox/queue";
import { settlePlaces, useOutboxMessages } from "../outbox/unsent";
import { knowsServerTime, learnServerTime } from "../server-clock";

/**
 * A refused reply stays in the chat where it was written, among messages that this phone may hear
 * of only later. Those have the server's times, so it is placed once the server has said its own.
 */
export function useReplyPlaces() {
	const mine = useChatGeneration();
	const clock = useMutation(api.pieces.make.clock);
	const connected = useConnected();
	const unsettled = [...useOutboxMessages().values()].some(isUnsettled);
	// biome-ignore lint/plugin/no-unreasoned-effect: asks the server (Convex) for its time, and writes to the outbox on this phone.
	useEffect(() => {
		if (!unsettled) {
			return;
		}
		if (knowsServerTime()) {
			settlePlaces(mine);
			return;
		}
		if (!connected) {
			return;
		}
		const askedAt = Date.now();
		clock({})
			.then((server) => {
				learnServerTime(server, askedAt);
				if (knowsServerTime()) {
					settlePlaces(mine);
				}
			})
			.catch(() => undefined);
	}, [clock, connected, mine, unsettled]);
}
