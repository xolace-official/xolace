import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation } from "convex/react";
import { useRef } from "react";

const EVERY_MS = 3000;

/** Tells the other person you are typing, now and then: each telling shows for 5 seconds. */
export function useTellTyping(
	conversationId: Id<"chat_conversations"> | undefined,
	offline: boolean
) {
	const tell = useMutation(api.chat.typing.set);
	const toldAt = useRef(Number.NEGATIVE_INFINITY);
	return {
		/** The server stopped it with the message, so the next letter tells again. */
		sent: () => {
			toldAt.current = Number.NEGATIVE_INFINITY;
		},
		typed: () => {
			const now = performance.now();
			// Offline, Convex would keep it and tell them once you are back, long after.
			if (!conversationId || offline || now - toldAt.current < EVERY_MS) {
				return;
			}
			toldAt.current = now;
			tell({ conversationId }).catch(() => undefined);
		},
	};
}
