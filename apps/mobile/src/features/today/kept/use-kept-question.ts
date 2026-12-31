import { useAuth } from "@clerk/expo";
import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQueryOf } from "@/lib/convex/use-stable-query-of";
import { pendingPromptOf, useAppStore } from "@/store/store";
import type { Today } from "../today-data";

const { get } = api.keptQuestions.keep;

/** The question they kept, to answer in Reflect or let go. */
export function useKeptQuestion(): {
	/** Has Reflect open with it. */
	choose: () => void;
	kept: Today["state"]["kept"];
	letGo: () => void;
	/** They no longer want the reminder they asked for. */
	turnOffReminder: () => void;
} {
	const { userId } = useAuth();
	const clerkUserId = userId ?? undefined;
	const now = useQueryNow(HOUR_MS);
	const kept = useStableQueryOf(userId ?? null, get, { clerkUserId, now });
	const drop = useMutation(api.keptQuestions.keep.letGo).withOptimisticUpdate(
		(store, { keptId }) => {
			for (const { args, value } of store.getAllQueries(get)) {
				if (value?.keptId === keptId) {
					store.setQuery(get, args, null);
				}
			}
		}
	);
	const chooseReminder = useMutation(
		api.keptQuestions.remind.choose
	).withOptimisticUpdate((store, { sessionId }) => {
		for (const { args, value } of store.getAllQueries(get)) {
			if (value?.sessionId === sessionId) {
				store.setQuery(get, args, { ...value, remindAt: undefined });
			}
		}
	});
	return {
		choose: () => {
			if (kept) {
				useAppStore.getState().setPendingEventPrompt({
					expiresAt: kept.expiresAt,
					keptId: kept.keptId,
					pickedAt: Date.now(),
					text: kept.text,
					userId: clerkUserId,
				});
			}
		},
		kept: kept && {
			reminder: kept.remindAt !== undefined && kept.remindAt > now,
			text: kept.text,
		},
		letGo: () => {
			if (!kept) {
				return;
			}
			const { clearPendingPrompt, pendingEventPrompt } = useAppStore.getState();
			if (pendingPromptOf(pendingEventPrompt, userId)?.keptId === kept.keptId) {
				clearPendingPrompt(userId);
			}
			drop({ clerkUserId, keptId: kept.keptId }).catch(captureException);
		},
		turnOffReminder: () => {
			if (kept) {
				chooseReminder({
					clerkUserId,
					on: false,
					sessionId: kept.sessionId,
				}).catch(captureException);
			}
		},
	};
}
