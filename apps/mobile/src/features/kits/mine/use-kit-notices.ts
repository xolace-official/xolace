import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useEffectEvent } from "react";
import { type RemixNote, remixNotes } from "./your-kits-model";

/**
 * Quiet notes on kits of theirs that others remixed (#1239). Seen once they
 * leave Your kits, not on opening it: marked then, they'd go while being read.
 */
export function useKitNotices(): RemixNote[] {
	const notices = useQuery(api.kits.notices.list);
	const markSeen = useMutation(api.kits.notices.markSeen);
	const leave = useEffectEvent(() => {
		if (notices && notices.length > 0) {
			markSeen({ noticeIds: notices.map((notice) => notice.id) }).catch(
				(error: unknown) => captureException(error)
			);
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the server (Convex) the notes were seen when the screen closes.
	useEffect(() => () => leave(), []);
	return remixNotes(notices ?? []);
}
