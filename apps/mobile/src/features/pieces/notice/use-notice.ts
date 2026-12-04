import * as Sentry from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import { useEffect } from "react";
import { useAppActive } from "@/components/shared/use-app-active";
import type { Unseen } from "./notice-model";

const report = (error: unknown) => Sentry.captureException(error);

/** The maker's settled pieces they haven't seen yet, newest first (#1005); undefined while loading. */
export function useUnseenPieces(): readonly Unseen[] | undefined {
	return useQuery(api.pieces.notice.unseen);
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
	useEffect(() => {
		if (pending) {
			markSeen().catch(report);
		}
	}, [pending, markSeen]);
}
