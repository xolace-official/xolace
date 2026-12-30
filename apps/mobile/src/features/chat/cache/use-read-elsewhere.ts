import { useEffect } from "react";
import { useAppActive } from "@/components/shared/use-app-active";
import { readNotificationIds } from "@/lib/notification-suppression";
import { clearFromTray } from "@/lib/notification-tray";
import type { InboxRow } from "../chat-model";

/**
 * All it has, once nothing in it is unread. How far they are in one that isn't, it doesn't say. An
 * ended chat counts nothing: its dot says there is something they haven't read.
 */
const readTo = ({ lastItem, markedUnread, unread }: InboxRow): number =>
	unread === 0 && !markedUnread ? (lastItem?.ordinal ?? 0) : 0;

/** What they read on another phone goes from this one's tray, once the app is open. */
export function useReadElsewhere(inbox: InboxRow[] | undefined) {
	const active = useAppActive();
	// biome-ignore lint/plugin/no-unreasoned-effect: takes what was read from the phone's tray, as the server's answer says.
	useEffect(() => {
		if (active && inbox) {
			const read = new Map(
				inbox.map((row) => [row.conversationId as string, readTo(row)])
			);
			clearFromTray((presented) => readNotificationIds(presented, read));
		}
	}, [active, inbox]);
}
