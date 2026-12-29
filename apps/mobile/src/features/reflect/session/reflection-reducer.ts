import { WRITE_SCREENS } from "@/features/reflect/reflect-model";
import type {
	EntryType,
	ReflectionAction,
	ReflectionState,
	TypingClock,
} from "@/features/reflect/session/types";
import { MAX_TEXTURES } from "@/features/reflect/texture-sets";
import type { Draft } from "@/lib/reflect-draft";
import { joinDictation } from "@/lib/speech/dictation-transcript";

export const initialState: ReflectionState = {
	clarifyText: "",
	entryText: "",
	entryType: "typed",
	errorCode: null,
	errorMessage: "",
	heldSend: null,
	lastFeedbackType: null,
	missReason: null,
	screen: "idle",
	selectedTextures: [],
	typing: { froze: false, frozeAt: null, frozeMs: undefined, startedAt: null },
	unsent: false,
};

/** Feeling words on their own go as the text, so they aren't shown as text too. */
const typeSent = (state: ReflectionState): EntryType =>
	state.entryText.trim() ? state.entryType : "scaffold";

/** What a session gets as its text: their words, or the feeling words on their own. */
export const sentText = (
	state: Pick<ReflectionState, "entryText" | "selectedTextures">
): string =>
	state.entryText.trim() ? state.entryText : state.selectedTextures.join(", ");

/** Reflect as it opens: with what they had begun, if it was kept, or the wait if it's on its way. */
export function openedWith(
	draft: Draft | null,
	sending = false
): ReflectionState {
	const begun = withDraft(draft);
	return sending
		? { ...begun, entryType: typeSent(begun), screen: "processing" }
		: begun;
}

function withDraft(draft: Draft | null): ReflectionState {
	if (!draft) {
		return initialState;
	}
	return {
		...initialState,
		entryText: draft.text,
		entryType: draft.picks.length > 0 ? "hybrid" : "typed",
		selectedTextures: [...draft.picks],
	};
}

/**
 * An open session takes the screen: what they had begun is kept, as not its own. Unless
 * it was sent just that: the app was killed before it heard the words had arrived.
 */
function setAside(state: ReflectionState, rawInput?: string): ReflectionState {
	const composing = state.heldSend !== null || WRITE_SCREENS.has(state.screen);
	const begun = state.entryText !== "" || state.selectedTextures.length > 0;
	if (composing && begun && sentText(state) === rawInput) {
		return { ...state, entryType: typeSent(state), heldSend: null };
	}
	return {
		...state,
		heldSend: null,
		unsent: composing ? begun : state.unsent,
	};
}

/** `reducer`, plus the typing clock, stamped with when the action was dispatched. */
export function timedReducer(
	state: ReflectionState,
	action: ReflectionAction & { at: number }
): ReflectionState {
	const next = reducer(state, action);
	if (next.screen === state.screen) {
		return next;
	}
	const typing = clockTyping(next.typing, next.screen, action.at);
	return typing === next.typing ? next : { ...next, typing };
}

function clockTyping(
	clock: TypingClock,
	screen: ReflectionState["screen"],
	at: number
): TypingClock {
	if (screen === "typing-nudge") {
		return { ...clock, froze: true, frozeAt: at };
	}
	if (screen !== "typing") {
		return clock;
	}
	const resumed =
		clock.frozeAt === null
			? clock
			: {
					...clock,
					frozeAt: null,
					frozeMs: (clock.frozeMs ?? 0) + (at - clock.frozeAt),
				};
	return resumed.startedAt === null ? { ...resumed, startedAt: at } : resumed;
}

export function reducer(
	state: ReflectionState,
	action: ReflectionAction
): ReflectionState {
	switch (action.type) {
		case "TAP_INPUT":
			return {
				...state,
				entryType: state.selectedTextures.length > 0 ? "hybrid" : "typed",
				screen: "typing",
			};

		case "DISMISS_TYPING":
			return { ...state, screen: "idle" };

		case "DISCARD_DRAFT":
			return {
				...state,
				entryText: "",
				heldSend: null,
				screen: state.heldSend ? "idle" : state.screen,
				selectedTextures: [],
			};

		case "TEXT_CHANGE": {
			const entryType: EntryType =
				state.selectedTextures.length > 0 ? "hybrid" : "typed";
			return { ...state, entryText: action.text, entryType, screen: "typing" };
		}

		case "TOGGLE_TEXTURE": {
			if (state.selectedTextures.includes(action.word)) {
				return {
					...state,
					selectedTextures: state.selectedTextures.filter(
						(w) => w !== action.word
					),
				};
			}
			if (state.selectedTextures.length >= MAX_TEXTURES) {
				return state;
			}
			return {
				...state,
				selectedTextures: [...state.selectedTextures, action.word],
			};
		}

		case "SCAFFOLD_SUBMIT":
			return {
				...state,
				entryType: "scaffold",
				heldSend: null,
				screen: "processing",
			};

		case "PAUSE_TIMEOUT":
			if (state.screen !== "typing") {
				return state;
			}
			return { ...state, screen: "typing-nudge" };

		case "RESUME_TYPING":
			return { ...state, screen: "typing" };

		case "SUBMIT":
			return {
				...state,
				clarifyText: "",
				heldSend: null,
				screen: "processing",
			};

		case "HOLD_SEND":
			return { ...state, heldSend: action.send, screen: "processing" };

		case "THATS_IT":
			return { ...state, screen: "path-selection" };

		case "NOT_QUITE":
			return {
				...state,
				lastFeedbackType: "not_quite",
				missReason: null,
				screen: "clarify",
			};

		case "SAY_MORE":
			return {
				...state,
				lastFeedbackType: "say_more",
				missReason: null,
				screen: "clarify",
			};

		case "MISS_REASON":
			return { ...state, missReason: action.reason };

		case "BACK_TO_MIRROR":
			return { ...state, clarifyText: "", screen: "mirror" };

		case "CLARIFY_TEXT_CHANGE":
			return { ...state, clarifyText: action.text };

		case "SESSION_ERROR":
			return {
				...setAside(state, action.rawInput),
				errorCode: action.code ?? null,
				errorMessage: action.message,
				screen: "error",
				...(action.sendFailed && { unsent: true }),
			};

		case "SESSION_RESUMED":
			return { ...setAside(state, action.rawInput), screen: action.screen };

		case "VOICE_START":
			return { ...state, entryType: "voice", screen: "typing" };

		case "VOICE_TRANSCRIPT":
			return {
				...state,
				entryText: action.text,
				entryType: "voice",
				screen: "typing",
			};

		case "VOICE_APPEND":
			return {
				...state,
				entryText: joinDictation(state.entryText, action.text),
				entryType: "voice",
				screen: "typing",
			};

		case "CLEAR_TEXTURES":
			return { ...state, selectedTextures: [] };

		case "RESET":
			return state.unsent || state.heldSend
				? {
						...initialState,
						entryText: state.entryText,
						entryType: state.entryType,
						selectedTextures: state.selectedTextures,
					}
				: initialState;

		case "SEND_KEPT":
			return { ...state, unsent: true };

		case "REOPENED":
			return openedWith(action.draft, action.sending);

		default:
			return state;
	}
}
