import { api } from "@xolace/backend/convex/_generated/api";
import type { Id } from "@xolace/backend/convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { useCallback, useState } from "react";
import type { SessionMode } from "@/context/session-mode-context";
import type { Opening } from "@/features/reflect/reflect-model";
import { mapEntryType } from "@/features/reflect/session/session-service";
import type { EntryType } from "@/features/reflect/session/types";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { isStillSignedIn } from "@/lib/signed-in";
import { useAppStore } from "@/store/store";

const TURN_RELEVANT_STATES = new Set([
	"mirror_delivered",
	"confirmed",
	"path_selected",
	"path_in_progress",
	"completed",
]);

export function useSession(userId: string | null | undefined) {
	const [localSessionId, setLocalSessionId] = useState<Id<"sessions"> | null>(
		null
	);

	const activeSession = useQuery(
		api.sessions.getActive,
		localSessionId ? "skip" : undefined
	);
	const sessionId = localSessionId ?? activeSession?._id ?? null;

	const now = useQueryNow(HOUR_MS);
	const session = useQuery(
		api.sessions.getById,
		sessionId ? { now, sessionId } : "skip"
	);

	const shouldQueryTurns =
		sessionId !== null &&
		session?.state !== undefined &&
		TURN_RELEVANT_STATES.has(session.state);

	const turns = useQuery(
		api.sessionTurns.listBySession,
		shouldQueryTurns && sessionId !== null ? { sessionId } : "skip"
	);

	const initiateMutation = useMutation(api.sessions.initiate);
	const submitInputMutation = useMutation(api.sessions.submitInput);
	const confirmMirrorMutation = useMutation(api.sessions.confirmMirror);
	const selectPathMutation = useMutation(api.sessions.selectPath);
	const startPathMutation = useMutation(api.sessions.startPath);
	const completePathMutation = useMutation(api.sessions.completePath);
	const completeSessionMutation = useMutation(api.sessions.completeSession);
	const submitFeedbackMutation = useMutation(api.sessionTurns.submitFeedback);
	const abandonMutation = useMutation(api.sessions.abandon);
	const retryMutation = useMutation(api.sessions.retrySession);
	const recordEscalationResponseMutation = useMutation(
		api.escalation.response.recordUserResponse
	);

	const turnsCount = turns?.length ?? 0;
	/** Not known yet whether a session is open, or how far it got. */
	const isLoading = sessionId
		? session === undefined
		: activeSession === undefined;
	const serverState = session?.state ?? null;
	const mirrorText = session?.mirrorText ?? null;
	const errorMessage = session?.errorMessage ?? null;
	const errorCode = session?.errorCode ?? null;

	const initiateAndSubmit = useCallback(
		async (
			rawText: string,
			entryType: EntryType,
			/** What the write screen showed as they sent. */
			opening: Opening,
			sessionMode: SessionMode,
			inputDuration?: number,
			freezeOccurred = false,
			freezeDuration?: number,
			/** The feeling words they picked (B10), read with what they wrote. */
			textures: readonly string[] = []
		) => {
			const serverEntryType = mapEntryType(entryType);
			const fromEntryId =
				opening.source === "library"
					? (opening.ref as Id<"library_entries"> | undefined)
					: undefined;
			const newSessionId = await initiateMutation({
				clerkUserId: userId ?? undefined,
				entryType: serverEntryType,
				fromEntryId,
				opening,
				sessionMode,
			});
			if (fromEntryId || opening.source === "kept") {
				useAppStore.getState().clearPendingPrompt(userId);
			}

			try {
				// Convex sends what waited for a connection as whoever is signed in by then.
				if (!isStillSignedIn(userId)) {
					throw new Error("Another account signed in before the words went");
				}
				setLocalSessionId(newSessionId);
				await submitInputMutation({
					freezeDuration,
					freezeOccurred,
					inputDuration,
					rawInput: rawText,
					rawInputLength: rawText.length,
					rawText,
					sessionId: newSessionId,
					...(textures.length > 0 && { textures: [...textures] }),
				});
			} catch (error) {
				try {
					await abandonMutation({ sessionId: newSessionId });
				} catch {
					// The submit error below is the one the caller shows; this is cleanup.
				}
				setLocalSessionId(null);
				throw error;
			}
		},
		[userId, initiateMutation, submitInputMutation, abandonMutation]
	);

	const confirmMirror = useCallback(
		async (confirmationState: "confirmed" | "refined" | "gave_up") => {
			if (!sessionId) {
				return;
			}
			await confirmMirrorMutation({ confirmationState, sessionId });
		},
		[sessionId, confirmMirrorMutation]
	);

	const completeAsExit = useCallback(async () => {
		if (!sessionId) {
			return;
		}
		await completeSessionMutation({ sessionId, withFree: true });
	}, [sessionId, completeSessionMutation]);

	const selectPath = useCallback(
		async (pathChosen: "solo" | "peers" | "exit") => {
			if (!sessionId) {
				return;
			}
			await selectPathMutation({ pathChosen, sessionId });
		},
		[sessionId, selectPathMutation]
	);

	const startPath = useCallback(
		async (exerciseId?: string) => {
			if (!sessionId) {
				return;
			}
			await startPathMutation({
				exerciseId: exerciseId as Id<"exercises"> | undefined,
				sessionId,
			});
		},
		[sessionId, startPathMutation]
	);

	const completePath = useCallback(
		async (pathCompleted: boolean) => {
			if (!sessionId) {
				return;
			}
			await completePathMutation({ pathCompleted, sessionId, withFree: true });
		},
		[sessionId, completePathMutation]
	);

	const submitRefinement = useCallback(
		async (
			userFeedback: "not_quite" | "say_more",
			additionalRawText?: string
		) => {
			if (!sessionId) {
				return;
			}
			await submitFeedbackMutation({
				additionalRawText,
				sessionId,
				userFeedback,
				userInput: additionalRawText,
			});
		},
		[sessionId, submitFeedbackMutation]
	);

	const abandon = useCallback(async () => {
		if (!sessionId) {
			return;
		}
		try {
			await abandonMutation({ sessionId });
		} catch {
			// Best effort: a session the server already closed refuses the abandon,
			// and the reset goes ahead either way.
		}
	}, [sessionId, abandonMutation]);

	const retry = useCallback(async () => {
		if (!sessionId) {
			return;
		}
		await retryMutation({ sessionId });
	}, [sessionId, retryMutation]);

	const recordEscalationResponse = useCallback(
		async (userResponse: "engaged" | "dismissed") => {
			if (!sessionId) {
				return;
			}
			await recordEscalationResponseMutation({ sessionId, userResponse });
		},
		[sessionId, recordEscalationResponseMutation]
	);

	const resetSession = useCallback(() => {
		setLocalSessionId(null);
	}, []);

	return {
		abandon,
		completeAsExit,
		completePath,
		confirmMirror,
		errorCode,
		errorMessage,
		initiateAndSubmit,
		isLoading,
		mirrorText,
		recordEscalationResponse,
		resetSession,
		retry,
		selectPath,
		serverState,
		session,
		sessionId,
		startPath,
		submitRefinement,
		turns,
		turnsCount,
	};
}
