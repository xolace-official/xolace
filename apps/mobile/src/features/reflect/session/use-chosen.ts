import { useAuth } from "@clerk/expo";
import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import {
	type PendingEventPrompt,
	pendingPromptOf,
	useAppStore,
} from "@/store/store";

/**
 * The question they chose to answer, while it holds. A kept one stops holding once
 * Xolace no longer has it: let go or replaced on another phone, or switched off.
 */
export function useChosen(): PendingEventPrompt | null {
	const { userId } = useAuth();
	const pending = useAppStore((s) =>
		pendingPromptOf(s.pendingEventPrompt, userId)
	);
	const kept = useQuery(
		api.keptQuestions.keep.get,
		pending?.keptId ? { clerkUserId: userId ?? undefined } : "skip"
	);
	if (!pending || pending.expiresAt <= Date.now()) {
		return null;
	}
	const gone =
		pending.keptId && kept !== undefined && kept?.keptId !== pending.keptId;
	return gone ? null : pending;
}
