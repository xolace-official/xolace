import { useAuth } from "@clerk/expo";
import { api } from "@xolace/backend/api";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQueryOf } from "@/lib/convex/use-stable-query-of";
import {
	type PendingEventPrompt,
	pendingPromptOf,
	useAppStore,
} from "@/store/store";

/**
 * The question they chose to answer, while it holds. A kept one stops holding once
 * Xolace no longer has it: let go or replaced on another phone, or switched off. Nor
 * for a while after a hard session.
 */
export function useChosen(): PendingEventPrompt | null {
	const { userId } = useAuth();
	const pending = useAppStore((s) =>
		pendingPromptOf(s.pendingEventPrompt, userId)
	);
	const now = useQueryNow(HOUR_MS);
	const kept = useStableQueryOf(
		pending?.keptId ? `${userId} ${pending.keptId}` : null,
		api.keptQuestions.keep.get,
		pending?.keptId ? { clerkUserId: userId ?? undefined, now } : "skip"
	);
	if (!pending || pending.expiresAt <= Date.now()) {
		return null;
	}
	const gone =
		pending.keptId && kept !== undefined && kept?.keptId !== pending.keptId;
	return gone ? null : pending;
}
