import { useAuth } from "@clerk/expo";
import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation, useQuery } from "convex/react";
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
	const question = useQuery(
		get,
		sessionId ? { clerkUserId, sessionId } : "skip"
	);
	const show = useMutation(markShown);
	const keep = useMutation(api.keptQuestions.keep.keep).withOptimisticUpdate(
		(store, args) => {
			const offer = store.getQuery(get, args);
			if (offer) {
				store.setQuery(get, args, { ...offer, kept: true, replaces: false });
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
