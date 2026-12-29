import { useConvex } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

/** As long as a button waits before staff are told that there is no answer yet. */
export const ANSWERS_WITHIN_MS = 10_000;

/** How a change went, for a toast. */
export interface Said {
	description?: string;
	kind: "error" | "info" | "success";
	title: string;
}

/** Shows it. Once staff have left the page it is of, it says so: they may be on another report. */
function say({ description, kind, title }: Said, hasLeft: boolean) {
	const said = [hasLeft && "On the page you were on before.", description]
		.filter(Boolean)
		.join(" ");
	if (said) {
		toast[kind](title, { description: said });
	} else {
		toast[kind](title);
	}
}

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
		onDone: (answer: Answer, args: Args) => Said | undefined;
		onFail: (error: unknown) => Said;
	}
) {
	const convex = useConvex();
	const [isSending, setIsSending] = useState(false);
	/** What has no answer yet. Longer than `isSending`: a button comes back before one does. */
	const [unanswered, setUnanswered] = useState<Args>();
	const isUnanswered = useRef<boolean>(false);
	const hasLeft = useRef<boolean>(false);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

	// biome-ignore lint/plugin/no-unreasoned-effect: an answer can come after the page is gone, and only leaving it says so
	useEffect(() => {
		hasLeft.current = false;
		return () => {
			hasLeft.current = true;
			clearTimeout(timer.current);
		};
	}, []);

	const settle = (said: Said | undefined) => {
		clearTimeout(timer.current);
		isUnanswered.current = false;
		setIsSending(false);
		setUnanswered(undefined);
		if (said) {
			say(said, hasLeft.current);
		}
	};
	const send = (args: Args) => {
		if (!isUnanswered.current) {
			if (!convex.connectionState().isWebSocketConnected) {
				say(onFail(new Error("Not connected")), false);
				return;
			}
			isUnanswered.current = true;
			setUnanswered(args);
			mutate(args).then(
				(answer) => settle(onDone(answer, args)),
				(error) => settle(onFail(error))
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
	return { isSending, send, unanswered };
}
