import { useAuth } from "@clerk/expo";
import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation } from "convex/react";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQueryOf } from "@/lib/convex/use-stable-query-of";
import type { SessionEnd } from "../session-end-data";
import { reminderOf } from "../session-end-model";
import { usePushAllowed } from "./use-push-allowed";

const { get, markShown } = api.keptQuestions.offer;

type Question = NonNullable<SessionEnd["state"]["question"]>;

/** The question this session offers to keep. It arrives once Xolace knows no follow-up opened. */
export function useKeepQuestion(sessionId: Id<"sessions"> | null): {
	keep: () => void;
	question: Question | null;
	remind: (on: boolean) => void;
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
	const pushAllowed = usePushAllowed();
	const chooseReminder = useMutation(
		api.keptQuestions.remind.choose
	).withOptimisticUpdate((store, { on, sessionId: of }) => {
		for (const { args, value } of store.getAllQueries(get)) {
			if (value && args.sessionId === of) {
				store.setQuery(get, args, { ...value, reminder: on });
			}
		}
	});
	return {
		keep: () => {
			if (sessionId) {
				keep({ clerkUserId, sessionId }).catch(captureException);
			}
		},
		question: question
			? {
					kept: question.kept,
					reminder: reminderOf(question, pushAllowed),
					replaces: question.replaces,
					text: question.text,
				}
			: null,
		remind: (on) => {
			if (sessionId) {
				chooseReminder({ clerkUserId, on, sessionId }).catch(captureException);
			}
		},
		shown: () => {
			if (sessionId) {
				show({ clerkUserId, sessionId }).catch(captureException);
			}
		},
	};
}
