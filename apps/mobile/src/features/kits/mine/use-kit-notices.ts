import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useEffectEvent } from "react";
import {
	knownNotices,
	type NumbersNotice,
	numbersNotices,
	type RemixNotice,
	type ReviewNotice,
	remixNotices,
	reviewNotices,
} from "./your-kits-model";

/**
 * Quiet notices on kits of theirs: one made from theirs is on the
 * shelf (#1239), its numbers show
 * for the first time (#1254), or the team
 * decided on one (#1244), looked at a kit they reported (#1247), or took
 * down one they had (#1248). Seen once they
 * leave Your kits, not on opening it: marked then, they'd go while being read.
 */
export function useKitNotices(): {
	numbers: NumbersNotice[];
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
	return {
		numbers: numbersNotices(notices),
		remixed: remixNotices(notices),
		reviewed: reviewNotices(notices),
	};
}
