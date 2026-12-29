import { useState } from "react";
import { type Thread, withoutOver } from "../chat-model";
import { serverTime } from "../server-clock";

/**
 * The chat as it stands now: the server's `answer`, or before the first one `copy`, which this phone
 * kept. While the server can't say that a restriction is over, its clock does. What that opened
 * stays open as the connection comes back, or the field would close under them until the server has
 * answered anew.
 */
export function useAsOf(
	{ answer, copy }: { answer: Thread | null | undefined; copy?: Thread },
	connected: boolean,
	minute: number
): Thread | null | undefined {
	const [opened, setOpened] = useState<Thread | null>(null);
	const thread = answer === undefined ? copy : answer;
	const isSaid = connected && answer !== undefined && opened !== thread;
	if (!thread || isSaid) {
		return thread;
	}
	const now = withoutOver(thread, serverTime(minute));
	if (now !== thread && opened !== thread) {
		setOpened(thread);
	}
	return now;
}
