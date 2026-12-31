import { useAuth } from "@clerk/expo";
import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation } from "convex/react";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQueryOf } from "@/lib/convex/use-stable-query-of";
import type { SessionEnd } from "../session-end-data";

const { get, markShown } = api.keptQuestions.offer;

/** The question this session offers to keep. It arrives once Xolace knows no follow-up opened. */
export function useKeepQuestion(sessionId: Id<"sessions"> | null): {
	keep: () => void;
	question: SessionEnd["state"]["question"];
	shown: () => void;
} {
	const { userId } = useAuth();
	const clerkUserId = userId ?? undefined;
	const now = useQueryNow(HOUR_MS);
	const question = useStableQueryOf(
		sessionId && `${userId} ${sessionId}`,
		get,
		sessionId ? { clerkUserId, now, sessionId } : "skip"
	);
	const show = useMutation(markShown);
	const keep = useMutation(api.keptQuestions.keep.keep).withOptimisticUpdate(
		(store, kept) => {
			for (const { args, value } of store.getAllQueries(get)) {
				if (value && args.sessionId === kept.sessionId) {
					store.setQuery(get, args, { ...value, kept: true, replaces: false });
				}
			}
		}
	);
	return {
		keep: () => {
			if (sessionId) {
				keep({ clerkUserId, sessionId }).catch(captureException);
			}
		},
		question: question ?? null,
		shown: () => {
			if (sessionId) {
				show({ clerkUserId, sessionId }).catch(captureException);
			}
		},
	};
}
