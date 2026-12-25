import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation } from "convex/react";
import { useRef } from "react";
import { useCantReachXolace } from "@/lib/connection/use-connection";

const EVERY_MS = 3000;

/** Tells the other person you are typing, now and then: each telling shows for 5 seconds. */
export function useTellTyping(
	conversationId: Id<"chat_conversations"> | undefined
) {
	const cantReach = useCantReachXolace();
	const tell = useMutation(api.chat.typing.set);
	const toldAt = useRef(Number.NEGATIVE_INFINITY);
	return {
		/** The server stopped it with the message, so the next letter tells again. */
		sent: () => {
			toldAt.current = Number.NEGATIVE_INFINITY;
		},
		typed: () => {
			const now = performance.now();
			// Convex would keep it and tell them once it is connected again, long after.
			if (!conversationId || cantReach || now - toldAt.current < EVERY_MS) {
				return;
			}
			toldAt.current = now;
			// Nothing to tell them about: the next letters say it again.
			tell({ conversationId }).catch(() => undefined);
		},
	};
}
