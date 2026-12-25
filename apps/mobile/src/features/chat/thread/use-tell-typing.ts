import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation } from "convex/react";
import { useLayoutEffect, useRef } from "react";
import { useCantReachXolace } from "@/lib/connection/use-connection";

const EVERY_MS = 3000;
/** An answer slower than this could have been waiting for a connection, so it can't tell the time. */
const QUICK_MS = 2000;

/** How far the server's clock is ahead of this phone's, as the last quick answer had it. */
let serverAhead = 0;

/** Learns the server's time from an answer. True when this phone had it wrong. */
function learnTime(serverTime: number, askedAt: number): boolean {
	const took = Date.now() - askedAt;
	if (took < 0 || took > QUICK_MS) {
		return false;
	}
	const ahead = serverTime - askedAt;
	const wrong = Math.abs(ahead - serverAhead) > QUICK_MS;
	serverAhead = ahead;
	return wrong;
}

/**
 * Tells the other person you are typing, now and then: each telling shows for 5 seconds.
 * `typed` stays the same function while the connection comes and goes: the glass field can
 * miss a key when its listener is swapped.
 */
export function useTellTyping(
	conversationId: Id<"chat_conversations"> | undefined
) {
	const cantReach = useCantReachXolace();
	const cantReachNow = useRef(cantReach);
	// biome-ignore lint/plugin/no-unreasoned-effect: `typed` reads it as a key is pressed, and must not change with it.
	useLayoutEffect(() => {
		cantReachNow.current = cantReach;
	}, [cantReach]);
	const tell = useMutation(api.chat.typing.set);
	const toldAt = useRef(Number.NEGATIVE_INFINITY);
	const tellNext = () => {
		toldAt.current = Number.NEGATIVE_INFINITY;
	};
	return {
		/** What they type after a message is typing again, so the next letter tells it. */
		sent: tellNext,
		typed: async () => {
			const now = performance.now();
			// Convex would keep each one, and send them all before the next message once it can.
			if (
				!conversationId ||
				cantReachNow.current ||
				now - toldAt.current < EVERY_MS
			) {
				return;
			}
			toldAt.current = now;
			const askedAt = Date.now();
			try {
				// One that waits for a connection is told late: the server drops it by its time.
				const typedAt = askedAt + serverAhead;
				if (learnTime(await tell({ conversationId, typedAt }), askedAt)) {
					tellNext();
				}
			} catch {
				// Nothing to tell them about: the next letters say it again.
			}
		},
	};
}
