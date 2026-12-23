import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useEffectEvent } from "react";
import {
	knownNotices,
	type RemixNotice,
	type ReviewNotice,
	remixNotices,
	reviewNotices,
} from "./your-kits-model";

/**
 * Quiet notices on kits of theirs: others remixed one (#1239), or the team
 * decided on one (#1244), looked at a kit they reported (#1247), or took
 * down one they had (#1248). Seen once they
 * leave Your kits, not on opening it: marked then, they'd go while being read.
 */
export function useKitNotices(): {
	remixed: RemixNotice[];
	reviewed: ReviewNotice[];
} {
	const notices = knownNotices(useQuery(api.kits.notices.list) ?? []);
	const markSeen = useMutation(api.kits.notices.markSeen);
	const leave = useEffectEvent(() => {
		if (notices.length > 0) {
			markSeen({ noticeIds: notices.map((notice) => notice.id) }).catch(
				(error: unknown) => captureException(error)
			);
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the server (Convex) the notices were seen when the screen closes.
	useEffect(() => () => leave(), []);
	return { remixed: remixNotices(notices), reviewed: reviewNotices(notices) };
}
