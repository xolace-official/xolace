import { useAuth } from "@clerk/expo";
import {
	REFINEMENT_MAX_TURNS,
	type SessionErrorCode,
} from "@xolace/backend/shared";
// AppMetrics, not Observe: on Android `Observe.logEvent` resolves to undefined
// (the host object answers `'logEvent' in target` without exposing the method).
import { AppMetrics } from "expo-observe";
import { usePostHog } from "posthog-react-native";
import {
	useCallback,
	useEffect,
	useEffectEvent,
	useReducer,
	useRef,
	useState,
} from "react";
import { useSessionMode } from "@/context/session-mode-context";
import { trackOpeningAnswered } from "@/features/reflect/analytics";
import type { Opening } from "@/features/reflect/reflect-model";
import {
	extractErrorMessage,
	isMaxRefinementError,
	leavesWriting,
	projectScreen,
	takesScreen,
} from "@/features/reflect/session/session-service";
import type {
	FeedbackType,
	HeldSend,
	ReflectionAction,
	ReflectionStateName,
} from "@/features/reflect/session/types";
import { useSession } from "@/features/reflect/session/use-session";
import { useDictation } from "@/features/reflect/write/dictation/use-dictation";
import { trackFirstReflection } from "@/lib/intake-analytics";
import {
	clearReflectDraft,
	flushReflectDraft,
	onReflectDraftWiped,
	readReflectDraft,
} from "@/lib/reflect-draft";
import { sendOnItsWay, sendReflectDraft } from "@/lib/reflect-send";
import { isStillSignedIn } from "@/lib/signed-in";
import { useMarkToolUsed } from "@/lib/tool-use/use-mark-tool-used";
import { openedWith, sentText, timedReducer } from "./reflection-reducer";

/** What an open session puts on screen: with it gone, they would be stuck there. */
const SESSION_SCREENS: ReadonlySet<ReflectionStateName> = new Set([
	"processing",
	"mirror",
	"clarify",
	"gave-up",
	"path-selection",
	"escalation",
]);

export function useReflectionMachine() {
	const { userId } = useAuth();
	const { mode } = useSessionMode();
	const [state, dispatchAt] = useReducer(timedReducer, userId, (id) =>
		openedWith(readReflectDraft(id), sendOnItsWay(id) !== undefined)
	);
	// Stable like a reducer's dispatch: this hook bails out of the compiler (try/finally),
	// so the callbacks below list their deps by hand.
	const dispatch = useCallback(
		(action: ReflectionAction) => dispatchAt({ ...action, at: Date.now() }),
		[]
	);
	const [draftOwner, setDraftOwner] = useState(userId);
	if (draftOwner !== userId) {
		setDraftOwner(userId);
		dispatch({
			draft: readReflectDraft(userId),
			sending: sendOnItsWay(userId) !== undefined,
			type: "REOPENED",
		});
	}
	const posthog = usePostHog();
	const voicePrefixRef = useRef<string>("");
	const {
		isRecording,
		plusDictation,
		dictationUpsell,
		startRecording,
		stopRecording,
		abortRecording,
	} = useDictation(
		(text) => dispatch({ text, type: "VOICE_APPEND" }),
		(partial) => {
			const prefix = voicePrefixRef.current;
			const text = prefix ? `${prefix} ${partial}` : partial;
			dispatch({ text, type: "VOICE_TRANSCRIPT" });
		}
	);
	// biome-ignore lint/plugin/no-unreasoned-effect: listens for the draft being wiped (the draft store).
	useEffect(
		() => onReflectDraftWiped(() => dispatch({ type: "DISCARD_DRAFT" })),
		[dispatch]
	);
	const {
		sessionId,
		session,
		serverState,
		mirrorText,
		errorCode,
		errorMessage,
		turnsCount,
		isLoading,
		initiateAndSubmit,
		confirmMirror,
		selectPath,
		completeAsExit,
		submitRefinement,
		recordEscalationResponse,
		abandon,
		retry,
		resetSession,
	} = useSession(userId);

	const markToolUsed = useMarkToolUsed();
	const prevServerStateRef = useRef<string | null>(null);
	const shownSessionRef = useRef<typeof sessionId>(null);
	const submitTimestampRef = useRef<number | null>(null);
	const busyRef = useRef<boolean>(false);

	const clearRefs = useCallback(() => {
		prevServerStateRef.current = null;
		submitTimestampRef.current = null;
		busyRef.current = false;
		voicePrefixRef.current = "";
	}, []);

	const dispatchError = useCallback(
		(message: string, code?: SessionErrorCode, rawInput?: string) => {
			dispatch({ code, message, rawInput, type: "SESSION_ERROR" });
			posthog.capture("ai_error", { reason: message });
		},
		[dispatch, posthog]
	);

	const taken = serverState !== null && takesScreen(serverState);
	const takenRef = useRef<boolean>(taken);
	// biome-ignore lint/plugin/no-unreasoned-effect: keeps whether an open session (Convex) has the screen for a send that fails later.
	useEffect(() => {
		takenRef.current = taken;
	}, [taken]);
	const sendFailed = useCallback(
		(error: unknown) =>
			// The open session may be a crisis, with help on screen: an error never covers it.
			dispatch(
				takenRef.current
					? { type: "SEND_KEPT" }
					: {
							message: extractErrorMessage(error),
							sendFailed: true,
							type: "SESSION_ERROR",
						}
			),
		[dispatch]
	);
	/** Done with a session: back to writing, or to the wait if a send is still on its way. */
	const startAgain = useCallback(
		() =>
			dispatch(
				sendOnItsWay(userId)
					? { draft: readReflectDraft(userId), sending: true, type: "REOPENED" }
					: { type: "RESET" }
			),
		[userId, dispatch]
	);
	const [landed, setLanded] = useState(false);
	// biome-ignore lint/plugin/no-unreasoned-effect: hears how a send made before Reflect was opened again ended (the send store).
	useEffect(() => {
		let here = true;
		sendOnItsWay(userId)?.then(
			() => {
				if (here) {
					setLanded(true);
				}
			},
			(error: unknown) => {
				if (here) {
					sendFailed(error);
				}
			}
		);
		return () => {
			here = false;
		};
	}, [userId, sendFailed]);

	// An open session waits for a take to end: stopping it would lose what they said.
	const taking =
		isRecording || (plusDictation !== null && plusDictation.phase !== "idle");
	const projectServerState = useEffectEvent(() => {
		if (taking || !serverState || serverState === prevServerStateRef.current) {
			return;
		}
		if (serverState === "mirror_delivered" && !mirrorText) {
			return;
		}
		prevServerStateRef.current = serverState;
		const rawInput = session?.rawInput;
		if (rawInput && rawInput === sentText(state)) {
			clearReflectDraft();
		}

		if (serverState === "completed" || serverState === "abandoned") {
			abortRecording();
			resetSession();
			clearRefs();
			startAgain();
			return;
		}

		if (serverState === "mirror_delivered") {
			const durationMs = submitTimestampRef.current
				? Date.now() - submitTimestampRef.current
				: undefined;
			submitTimestampRef.current = null;
			posthog.capture("mirror_arrived", { duration_ms: durationMs ?? null });
			// A reflection reached its mirror: the tool that opened it (if one did) was used.
			markToolUsed({ kind: "reflection" }, "reflection_mirrored");
			// Observe perf signal for the felt AI round-trip. Wrapped in try/catch: a throw
			// here runs before the screen dispatch and would take the mirror down (1.6.0 Android).
			if (durationMs !== undefined) {
				if (session) {
					trackOpeningAnswered(posthog, session);
				}
				try {
					AppMetrics.logEvent("mirror.generated", {
						attributes: {
							durationMs,
							escalated: !!session?.escalationTriggered,
						},
					});
				} catch (error) {
					console.warn("[observe] mirror.generated logEvent failed:", error);
				}
			}
			if (session?.escalationTriggered) {
				posthog.capture("escalation_triggered");
			}
		}

		const next = projectScreen(
			serverState,
			state.screen,
			!!session?.escalationTriggered
		);
		if (next === "error") {
			dispatchError(
				errorMessage ?? "Something went wrong.",
				errorCode ?? undefined,
				rawInput
			);
		} else if (next && (next !== state.screen || state.heldSend)) {
			dispatch({ rawInput, screen: next, type: "SESSION_RESUMED" });
		}
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: serverState, mirrorText and taking are the triggers; the effect event reads the rest fresh.
	// biome-ignore lint/plugin/no-unreasoned-effect: moves the screen to the session's state on the server (Convex), and logs a new mirror (PostHog).
	useEffect(() => {
		projectServerState();
	}, [serverState, mirrorText, taking]);

	const resetIfGone = useEffectEvent(() => {
		if (SESSION_SCREENS.has(state.screen)) {
			clearRefs();
			startAgain();
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: leaves the screen of a session that is gone from the server (Convex).
	useEffect(() => {
		if (sessionId) {
			shownSessionRef.current = sessionId;
			return;
		}
		// A send can land and its session close while the app is away: this never saw it open.
		if (isLoading || !(shownSessionRef.current || landed)) {
			return;
		}
		shownSessionRef.current = null;
		resetIfGone();
	}, [sessionId, isLoading, landed]);

	const loseSend = useCallback(
		(error: unknown) => {
			if (isStillSignedIn(userId)) {
				sendFailed(error);
				posthog.capture("ai_error", { reason: extractErrorMessage(error) });
			}
		},
		[userId, sendFailed, posthog]
	);

	const submitReflection = useCallback(
		async (opening: Opening, held?: HeldSend) => {
			if (busyRef.current || sendOnItsWay(userId)) {
				return;
			}
			// biome-ignore lint/style/useDestructuring: `const { typing } = state` reads as a capture of all of `state`, so useExhaustiveDependencies would want `state` as the dependency instead of `state.typing`.
			const typing = state.typing;
			const sent = held ?? {
				inputDuration:
					typing.startedAt === null ? undefined : Date.now() - typing.startedAt,
				mode,
				opening,
			};
			if (isLoading) {
				dispatch({ send: sent, type: "HOLD_SEND" });
				return;
			}
			busyRef.current = true;
			abortRecording();
			flushReflectDraft();
			dispatch({ type: "SUBMIT" });
			try {
				await sendReflectDraft(userId, () =>
					initiateAndSubmit(
						state.entryText,
						state.entryType,
						opening,
						sent.mode,
						sent.inputDuration,
						typing.froze,
						typing.frozeMs,
						state.selectedTextures
					)
				);
				posthog.capture("reflection_submitted", {
					entry_type: state.entryType,
					freeze_occurred: typing.froze,
					input_length: state.entryText.length,
				});
				trackFirstReflection(posthog);
				submitTimestampRef.current = Date.now();
			} catch (error) {
				loseSend(error);
			} finally {
				busyRef.current = false;
			}
		},
		[
			state.entryText,
			state.entryType,
			state.typing,
			state.selectedTextures,
			initiateAndSubmit,
			isLoading,
			mode,
			posthog,
			userId,
			dispatch,
			loseSend,
			abortRecording,
		]
	);

	const submitScaffold = useCallback(
		async (opening: Opening, held?: HeldSend) => {
			if (busyRef.current || sendOnItsWay(userId)) {
				return;
			}
			const sent = held ?? { inputDuration: undefined, mode, opening };
			if (isLoading) {
				dispatch({ send: sent, type: "HOLD_SEND" });
				return;
			}
			busyRef.current = true;
			flushReflectDraft();
			dispatch({ type: "SCAFFOLD_SUBMIT" });
			try {
				await sendReflectDraft(userId, () =>
					initiateAndSubmit(
						state.selectedTextures.join(", "),
						"scaffold",
						opening,
						sent.mode,
						undefined,
						false,
						undefined,
						state.selectedTextures
					)
				);
				posthog.capture("reflection_submitted", {
					entry_type: "scaffold",
					freeze_occurred: false,
					input_length: state.selectedTextures.length,
				});
				trackFirstReflection(posthog);
				submitTimestampRef.current = Date.now();
			} catch (error) {
				loseSend(error);
			} finally {
				busyRef.current = false;
			}
		},
		[
			state.selectedTextures,
			initiateAndSubmit,
			isLoading,
			mode,
			posthog,
			userId,
			dispatch,
			loseSend,
		]
	);

	/** Known, and either none is open or it leaves the write screen up. */
	const mayWrite =
		!isLoading && (serverState === null || leavesWriting(serverState));

	const { heldSend } = state;
	const sendHeld = useEffectEvent(() => {
		// An open session takes the screen instead, and the words stay a draft.
		if (!(heldSend && mayWrite)) {
			return;
		}
		if (state.entryText.trim()) {
			submitReflection(heldSend.opening, heldSend);
		} else {
			submitScaffold(heldSend.opening, heldSend);
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: sends what waited to hear from the server (Convex) that no other session is open.
	useEffect(() => {
		if (heldSend && !isLoading) {
			sendHeld();
		}
	}, [heldSend, isLoading]);

	const submitClarification = useCallback(async () => {
		if (busyRef.current) {
			return;
		}
		busyRef.current = true;
		abortRecording();
		dispatch({ type: "SUBMIT" });
		const feedbackType: FeedbackType = state.lastFeedbackType ?? "not_quite";
		try {
			await submitRefinement(feedbackType, state.clarifyText);
		} catch (error) {
			if (isMaxRefinementError(error)) {
				dispatch({ screen: "gave-up", type: "SESSION_RESUMED" });
			} else {
				dispatchError(extractErrorMessage(error));
			}
		} finally {
			busyRef.current = false;
		}
	}, [
		state.clarifyText,
		state.lastFeedbackType,
		submitRefinement,
		dispatch,
		dispatchError,
		abortRecording,
	]);

	const handleThatsIt = useCallback(async () => {
		if (busyRef.current) {
			return;
		}
		busyRef.current = true;
		dispatch({ type: "THATS_IT" });
		try {
			const confirmationState = turnsCount > 0 ? "refined" : "confirmed";
			await confirmMirror(confirmationState);
			posthog.capture("mirror_confirmed", { turns_count: turnsCount });
		} catch (error) {
			dispatchError(extractErrorMessage(error));
		} finally {
			busyRef.current = false;
		}
	}, [turnsCount, confirmMirror, posthog, dispatch, dispatchError]);

	const handleNotQuite = useCallback((): boolean => {
		if (state.screen !== "mirror") {
			return false;
		}
		if (turnsCount >= REFINEMENT_MAX_TURNS) {
			dispatch({ screen: "gave-up", type: "SESSION_RESUMED" });
			return false;
		}
		posthog.capture("mirror_not_quite", {
			claimStrength: session?.claimStrength ?? null,
			sessionId,
			turns_count: turnsCount,
		});
		dispatch({ type: "NOT_QUITE" });
		return true;
	}, [
		state.screen,
		turnsCount,
		posthog,
		sessionId,
		session?.claimStrength,
		dispatch,
	]);

	const handleSayMore = useCallback((): boolean => {
		if (state.screen !== "mirror") {
			return false;
		}
		if (turnsCount >= REFINEMENT_MAX_TURNS) {
			dispatch({ screen: "gave-up", type: "SESSION_RESUMED" });
			return false;
		}
		posthog.capture("mirror_say_more", {
			claimStrength: session?.claimStrength ?? null,
			sessionId,
			turns_count: turnsCount,
		});
		dispatch({ type: "SAY_MORE" });
		return true;
	}, [
		state.screen,
		turnsCount,
		posthog,
		sessionId,
		session?.claimStrength,
		dispatch,
	]);

	const handleGaveUpPathSelection = useCallback(async () => {
		if (busyRef.current) {
			return;
		}
		busyRef.current = true;
		try {
			await confirmMirror("gave_up");
			dispatch({ type: "THATS_IT" });
		} catch (error) {
			dispatchError(extractErrorMessage(error));
		} finally {
			busyRef.current = false;
		}
	}, [confirmMirror, dispatch, dispatchError]);

	const handleSelectExit = useCallback(async () => {
		if (busyRef.current) {
			return;
		}
		busyRef.current = true;
		try {
			await completeAsExit();
			posthog.capture("path_selected", { path: "exit" });
		} catch (error) {
			dispatchError(extractErrorMessage(error));
		} finally {
			busyRef.current = false;
		}
	}, [completeAsExit, posthog, dispatchError]);

	// Resolve false only when the selection failed and the error screen is up.
	const handleSelectSolo = useCallback(async (): Promise<boolean> => {
		if (busyRef.current) {
			return true;
		}
		busyRef.current = true;
		try {
			await selectPath("solo");
			posthog.capture("path_selected", { path: "solo" });
			return true;
		} catch (error) {
			dispatchError(extractErrorMessage(error));
			return false;
		} finally {
			busyRef.current = false;
		}
	}, [selectPath, posthog, dispatchError]);

	const handleSelectPeers = useCallback(async (): Promise<boolean> => {
		if (busyRef.current) {
			return true;
		}
		busyRef.current = true;
		try {
			await selectPath("peers");
			posthog.capture("path_selected", { path: "peers" });
			return true;
		} catch (error) {
			dispatchError(extractErrorMessage(error));
			return false;
		} finally {
			busyRef.current = false;
		}
	}, [selectPath, posthog, dispatchError]);

	const handleEscalationEngage = useCallback(async () => {
		if (busyRef.current) {
			return;
		}
		busyRef.current = true;
		try {
			await recordEscalationResponse("engaged");
			posthog.capture("escalation_engaged");
		} catch (error) {
			dispatchError(extractErrorMessage(error));
		} finally {
			busyRef.current = false;
		}
	}, [recordEscalationResponse, posthog, dispatchError]);

	const handleEscalationContinue = useCallback(async () => {
		if (busyRef.current) {
			return;
		}
		busyRef.current = true;
		try {
			const confirmation = turnsCount > 0 ? "refined" : "confirmed";
			await confirmMirror(confirmation);
			dispatch({ type: "THATS_IT" });
		} catch (error) {
			dispatchError(extractErrorMessage(error));
		} finally {
			busyRef.current = false;
		}
	}, [turnsCount, confirmMirror, dispatch, dispatchError]);

	const handleEscalationDismiss = useCallback(async () => {
		if (busyRef.current) {
			return;
		}
		busyRef.current = true;
		try {
			await recordEscalationResponse("dismissed");
			const confirmation = turnsCount > 0 ? "refined" : "confirmed";
			await confirmMirror(confirmation);
			dispatch({ type: "THATS_IT" });
		} catch (error) {
			dispatchError(extractErrorMessage(error));
		} finally {
			busyRef.current = false;
		}
	}, [
		recordEscalationResponse,
		confirmMirror,
		turnsCount,
		dispatch,
		dispatchError,
	]);

	const startVoiceFromIdle = async () => {
		if (isRecording) {
			stopRecording();
			return;
		}
		voicePrefixRef.current = state.entryText.trim();
		await startRecording(() => dispatch({ type: "VOICE_START" }));
	};

	const startVoiceFromTyping = async () => {
		if (isRecording) {
			stopRecording();
			return;
		}
		voicePrefixRef.current = state.entryText.trim();
		await startRecording();
	};

	const handleDismissTyping = () => {
		abortRecording();
		dispatch({ type: "DISMISS_TYPING" });
	};

	const handleReset = useCallback(async () => {
		if (busyRef.current) {
			return;
		}
		busyRef.current = true;
		abortRecording();
		try {
			await abandon();
		} finally {
			resetSession();
			clearRefs();
			startAgain();
			busyRef.current = false;
		}
	}, [abandon, resetSession, clearRefs, abortRecording, startAgain]);

	const dispatchAction = (action: ReflectionAction) => {
		if (action.type === "DISCARD_DRAFT") {
			abortRecording();
		}
		dispatch(action);
	};

	const handleRetry = useCallback(async () => {
		if (busyRef.current) {
			return;
		}
		if (!sessionId) {
			// The words never got there: back to them, to send again.
			dispatch({ type: "RESET" });
			return;
		}
		busyRef.current = true;
		try {
			await retry();
		} catch (error) {
			dispatchError(extractErrorMessage(error));
		} finally {
			busyRef.current = false;
		}
	}, [sessionId, retry, dispatch, dispatchError]);

	return {
		abortRecording,
		claimStrength: session?.claimStrength ?? null,
		companionName:
			session?.entryType === "talk" ? (session.companionName ?? null) : null,
		dictationUpsell,
		dispatch: dispatchAction,
		escalationResources: session?.escalationResources ?? null,
		handleDismissTyping,
		handleEscalationContinue,
		handleEscalationDismiss,
		handleEscalationEngage,
		handleGaveUpPathSelection,
		handleNotQuite,
		handleReset,
		handleRetry,
		handleSayMore,
		handleSelectExit,
		handleSelectPeers,
		handleSelectSolo,
		handleThatsIt,
		isLoading,
		isRecording,
		mayWrite,
		mirrorText,
		plusDictation,
		processingStage:
			serverState === "processing" ? session?.processingStage : undefined,
		rawInput: session?.rawInput ?? "",
		sessionId,
		startVoiceFromIdle,
		startVoiceFromTyping,
		state,
		submitClarification,
		submitReflection,
		submitScaffold,
		toneUsed: session?.toneUsed ?? null,
		turnsCount,
	};
}
