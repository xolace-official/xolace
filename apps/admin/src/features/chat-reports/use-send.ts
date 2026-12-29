import { useConvex } from "convex/react";
import { useRef } from "react";

/** As long as a button waits before it says that nothing came back. */
export const ANSWERS_WITHIN_MS = 10_000;

/**
 * Sends a change, and gives up waiting for its answer after a while. With no connection Convex
 * holds a change and sends it once it is back, which would leave a button off until then, and do
 * later what staff were told had failed. So nothing is sent then. One that did go and isn't
 * answered yet is waited for again when it is tried again, never sent twice.
 */
export function useSend<Args, Answer>(send: (args: Args) => Promise<Answer>) {
	const convex = useConvex();
	const unanswered = useRef<{
		answer: Promise<Answer>;
		key: string;
	} | null>(null);

	return (args: Args): Promise<Answer> => {
		const key = JSON.stringify(args);
		if (unanswered.current?.key !== key) {
			if (!convex.connectionState().isWebSocketConnected) {
				return Promise.reject(new Error("Not connected"));
			}
			const answer = send(args);
			unanswered.current = { answer, key };
			const settle = () => {
				if (unanswered.current?.answer === answer) {
					unanswered.current = null;
				}
			};
			answer.then(settle, settle);
		}
		const { answer } = unanswered.current;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(
				() => reject(new Error("No answer")),
				ANSWERS_WITHIN_MS
			);
			answer.then(resolve, reject).finally(() => clearTimeout(timer));
		});
	};
}
