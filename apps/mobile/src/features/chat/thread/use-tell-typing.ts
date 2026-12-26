import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation } from "convex/react";
import { useLayoutEffect, useRef } from "react";
import { useCantReachXolace } from "@/lib/connection/use-connection";

const EVERY_MS = 3000;
/** How far the server's clock is ahead of this phone's, as its last answer had it. */
let serverAhead = 0;

/**
 * Tells the other person you are typing, now and then: each telling shows for 5 seconds.
 * It stays the same function while the connection comes and goes: the glass field can
 * miss a key when its listener is swapped.
 */
export function useTellTyping(
	conversationId: Id<"chat_conversations"> | undefined
) {
	const cantReach = useCantReachXolace();
	const cantReachNow = useRef(cantReach);
	// biome-ignore lint/plugin/no-unreasoned-effect: it is read as a key is pressed, and must not change with it.
	useLayoutEffect(() => {
		cantReachNow.current = cantReach;
	}, [cantReach]);
	const tell = useMutation(api.chat.typing.set);
	const toldAt = useRef(Number.NEGATIVE_INFINITY);
	return async () => {
		const now = performance.now();
		// Convex would keep each one, and send them all before the next message once it can.
		if (
			!conversationId ||
			cantReachNow.current ||
			now - toldAt.current < EVERY_MS
		) {
			return;
		}
		// Not sooner after a send either: that would tell them of one that is held or blocked.
		toldAt.current = now;
		const askedAt = Date.now();
		try {
			// One that waits for a connection is told late, and the server drops it by its time.
			const typedAt = askedAt + serverAhead;
			// Counts the way there as the server being ahead, so a slow connection isn't late.
			serverAhead = (await tell({ conversationId, typedAt })) - askedAt;
		} catch {
			// Nothing to tell them about: the next letters say it again.
		}
	};
}
