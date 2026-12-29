import { useConvex } from "convex/react";
import { useRef, useState } from "react";
import { toast } from "sonner";

/** As long as a button waits before staff are told that there is no answer yet. */
export const ANSWERS_WITHIN_MS = 10_000;

/**
 * Sends a change, one at a time, and says how it went whenever the answer comes. With no
 * connection Convex holds a change and sends it once it is back, so nothing is sent then. But it
 * takes a while to notice a dead line, and one sent into it goes out again later: no answer is not
 * a failure, and until there is one nothing else is sent, or a note could be saved twice.
 */
export function useSend<Args, Answer>(
	mutate: (args: Args) => Promise<Answer>,
	{
		onDone,
		onFail,
	}: {
		onDone: (answer: Answer, args: Args) => void;
		onFail: (error: unknown) => void;
	}
) {
	const convex = useConvex();
	const [isSending, setIsSending] = useState(false);
	const isUnanswered = useRef<boolean>(false);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

	const settle = () => {
		clearTimeout(timer.current);
		isUnanswered.current = false;
		setIsSending(false);
	};
	const send = (args: Args) => {
		if (!isUnanswered.current) {
			if (!convex.connectionState().isWebSocketConnected) {
				onFail(new Error("Not connected"));
				return;
			}
			isUnanswered.current = true;
			mutate(args).then(
				(answer) => {
					settle();
					onDone(answer, args);
				},
				(error) => {
					settle();
					onFail(error);
				}
			);
		}
		setIsSending(true);
		clearTimeout(timer.current);
		timer.current = setTimeout(() => {
			setIsSending(false);
			toast.info("No answer yet", {
				description: "It may still go through. Keep this page open to see.",
			});
		}, ANSWERS_WITHIN_MS);
	};
	return { isSending, send };
}
