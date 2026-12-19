import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import { usePostHog } from "posthog-react-native";
import { useEffect, useRef } from "react";
import { useAppActive } from "@/components/shared/use-app-active";
import { trackNoticeOpened, trackNoticeShown } from "@/lib/piece-analytics";
import type { Unseen } from "./notice-model";

const report = (error: unknown) => captureException(error);

/** The maker's settled pieces they haven't seen yet, newest first (#1005); undefined while loading. */
export function useUnseenPieces(): readonly Unseen[] | undefined {
	return useQuery(api.pieces.notice.unseen);
}

/** The banner for a settled piece is up (#1011): once per piece. */
export function useNoticeShown(shown: Unseen | null) {
	const posthog = usePostHog();
	const id = shown?._id;
	const outcome = shown?.state;
	// biome-ignore lint/plugin/no-unreasoned-effect: tells PostHog a notice showed.
	useEffect(() => {
		if (id && outcome) {
			trackNoticeShown(posthog, outcome);
		}
	}, [id, outcome, posthog]);
}

/**
 * The composer opened from a piece's push or banner (#1011): `from` and
 * `notice` are the link's. Once per link, not per render.
 */
export function useNoticeOpened(
	from: string | undefined,
	notice: string | undefined,
	piece: string | undefined
) {
	const posthog = usePostHog();
	const counted = useRef<string | null>(null);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells PostHog a notice was opened from a push or the banner, once per notice.
	useEffect(() => {
		const via = from === "push" || from === "banner" ? from : null;
		const outcome = notice === "ready" || notice === "failed" ? notice : null;
		const key = `${from}:${notice}:${piece}`;
		if (!(via && outcome) || counted.current === key) {
			return;
		}
		counted.current = key;
		trackNoticeOpened(posthog, via, outcome);
	}, [from, notice, piece, posthog]);
}

/** The Make tab's dot: a ready or failed piece not seen yet. */
export function usePiecesDot(): boolean {
	return (useUnseenPieces()?.length ?? 0) > 0;
}

/**
 * Your pieces or the thread is in front of the maker: every settled piece is
 * seen, now and as more settle, and the dot goes. Only while the app is in
 * the foreground: a route stays focused in the background, where a piece
 * that settles hasn't been seen.
 */
export function useSeeingPieces(focused: boolean) {
	const unseen = useUnseenPieces();
	const markSeen = useMutation(api.pieces.notice.markSeen).withOptimisticUpdate(
		(store) => {
			store.setQuery(api.pieces.notice.unseen, {}, []);
		}
	);
	const active = useAppActive();
	const pending = focused && active && (unseen?.length ?? 0) > 0;
	// biome-ignore lint/plugin/no-unreasoned-effect: marks the unseen pieces seen on the server (Convex) while Make is on screen.
	useEffect(() => {
		if (pending) {
			markSeen().catch(report);
		}
	}, [pending, markSeen]);
}
