import { DISPLAY_NAME_MAX_CODE_POINTS } from "@xolace/backend/shared";
import type { SafetyResource } from "@/components/shared/safety-step";
import {
	answered,
	CARDS,
	type Chip,
	cleared,
	type FollowUp,
	type Heard,
	heardNothing,
	heardOf,
	NOTHING_HEARD,
	pickChip,
	type Reading,
} from "@/features/intake/v2/heard";
import type { MicFailure } from "@/lib/speech/use-listen-take";

export const ANSWER_MAX_CHARS = 1000;

export type IntakeV2Step =
	| "ask"
	| "listen"
	| "type"
	| "interpret"
	| "heard"
	| "name"
	| "safety"
	| "plus"
	| "done";

export type AnswerMode = "quick_reply" | "typed" | "voice" | "skipped";

export type HeardSource = "model" | "suggested" | "pick_list";

export type PlusOutcome = "purchased" | "dismissed" | "entitled";

export type ListenFailure = MicFailure | "nothing_heard";

export interface IntakeV2State {
	answer: string;
	/** Which of `CARDS` is on top while `step` is "heard"; the last one once past it. */
	card: number;
	draft: string;
	/** Flux's own question, which replaces the heading of the card it is about. */
	followUp: FollowUp | null;
	heard: Heard;
	heldSafety: SafetyResource[] | null;
	listenFailed: ListenFailure | null;
	mode: AnswerMode | null;
	name: string;
	plusOutcome: PlusOutcome | null;
	plusShown: boolean;
	read: HeardSource | null;
	readAs: Heard;
	resources: SafetyResource[];
	safetyRouted: boolean;
	step: IntakeV2Step;
	storeCalls: number;
	suggested: Heard;
}

export type IntakeV2Action =
	| { type: "START_TYPING" }
	| { type: "START_LISTENING" }
	| { type: "LISTEN_DONE"; transcript: string }
	| { type: "MIC_UNAVAILABLE"; reason: MicFailure }
	| { type: "QUICK_REPLY"; text: string }
	| { type: "SKIP" }
	| { type: "DRAFT_CHANGE"; text: string }
	| { type: "SEND" }
	| { type: "READ_DONE"; reading: Reading }
	| { type: "READ_FAILED" }
	| { type: "LATE_SAFETY"; resources: SafetyResource[] }
	| { type: "STORE_CALL"; active: boolean }
	| { type: "SAFETY_CONTINUE" }
	| { type: "PICK"; chip: Chip }
	| { type: "NEXT_CARD" }
	| { type: "SKIP_CARD" }
	| { type: "BACK" }
	| { type: "NAME_CHANGE"; name: string }
	| { type: "KEEP_NAME"; entitled: boolean }
	| { type: "PLUS_EXIT"; outcome: PlusOutcome }
	| { type: "PLUS_SAFETY_EXIT"; outcome?: "purchased" }
	| { type: "COMPLETE_FAILED" };

export const initialIntakeV2State = (name: string): IntakeV2State => ({
	answer: "",
	card: 0,
	draft: "",
	followUp: null,
	heard: NOTHING_HEARD,
	heldSafety: null,
	listenFailed: null,
	mode: null,
	name,
	plusOutcome: null,
	plusShown: false,
	read: null,
	readAs: NOTHING_HEARD,
	resources: [],
	safetyRouted: false,
	step: "ask",
	storeCalls: 0,
	suggested: NOTHING_HEARD,
});

export const micOn = (state: IntakeV2State): boolean =>
	state.listenFailed === null || state.listenFailed === "nothing_heard";

export const firstAnswerToOffer = (state: IntakeV2State): string =>
	state.safetyRouted ? "" : state.answer.trim();

export const voiceAnswer = (transcript: string): string =>
	transcript.trim().slice(0, ANSWER_MAX_CHARS).trim();

const FRESH_READ = {
	card: 0,
	followUp: null,
	heard: NOTHING_HEARD,
	read: null,
	readAs: NOTHING_HEARD,
	resources: [],
	suggested: NOTHING_HEARD,
} as const satisfies Partial<IntakeV2State>;

const toInterpret = (
	state: IntakeV2State,
	answer: string,
	mode: AnswerMode
): IntakeV2State => ({
	...state,
	...FRESH_READ,
	answer,
	mode,
	step: "interpret",
});

const LAST_CARD = CARDS.length - 1;

const nextCard = (state: IntakeV2State): IntakeV2State =>
	state.card < LAST_CARD
		? { ...state, card: state.card + 1 }
		: { ...state, step: "name" };

function back(state: IntakeV2State): IntakeV2State {
	switch (state.step) {
		case "listen":
		case "type":
			return { ...state, step: "ask" };
		case "heard":
			return state.card > 0
				? { ...state, card: state.card - 1 }
				: { ...state, draft: state.answer, step: "type" };
		case "name":
			if (state.safetyRouted) {
				return state;
			}
			return { ...state, step: state.mode === "skipped" ? "ask" : "heard" };
		default:
			return state;
	}
}

export const canGoBack = (state: IntakeV2State): boolean =>
	back(state) !== state;

function toSafety(
	state: IntakeV2State,
	resources: SafetyResource[]
): IntakeV2State {
	return {
		...state,
		heard: NOTHING_HEARD,
		heldSafety: null,
		plusOutcome:
			state.plusOutcome ?? (state.step === "plus" ? "dismissed" : null),
		read: null,
		readAs: NOTHING_HEARD,
		resources,
		safetyRouted: true,
		step: "safety",
		suggested: NOTHING_HEARD,
	};
}

function afterLateSafety(
	state: IntakeV2State,
	resources: SafetyResource[]
): IntakeV2State {
	if (state.safetyRouted) {
		return state;
	}
	return state.storeCalls > 0 || state.step === "done"
		? { ...state, heldSafety: resources }
		: toSafety(state, resources);
}

function afterStoreCall(state: IntakeV2State, active: boolean): IntakeV2State {
	const storeCalls = Math.max(0, state.storeCalls + (active ? 1 : -1));
	const next = { ...state, storeCalls };
	return storeCalls === 0 && state.heldSafety && state.step === "plus"
		? toSafety(next, state.heldSafety)
		: next;
}

function sourceOf(heard: Heard, suggested: Heard): HeardSource {
	if (!heardNothing(heard)) {
		return "model";
	}
	return heardNothing(suggested) ? "pick_list" : "suggested";
}

function afterReading(state: IntakeV2State, reading: Reading): IntakeV2State {
	if (reading.route === "safety") {
		return toSafety(state, reading.resources);
	}
	const heard = heardOf(reading.fields);
	const suggested = heardOf(reading.suggested ?? {});
	return {
		...state,
		followUp: reading.followUp ?? null,
		heard,
		read: sourceOf(heard, suggested),
		readAs: heard,
		step: "heard",
		suggested,
	};
}

export function intakeV2Reducer(
	state: IntakeV2State,
	action: IntakeV2Action
): IntakeV2State {
	switch (action.type) {
		case "START_TYPING":
			return state.step === "ask" ? { ...state, step: "type" } : state;
		case "START_LISTENING":
			return (state.step === "ask" || state.step === "type") && micOn(state)
				? { ...state, listenFailed: null, step: "listen" }
				: state;
		case "LISTEN_DONE": {
			if (state.step !== "listen") {
				return state;
			}
			const answer = voiceAnswer(action.transcript);
			if (answer.length === 0) {
				return { ...state, listenFailed: "nothing_heard", step: "type" };
			}
			return toInterpret(state, answer, "voice");
		}
		case "QUICK_REPLY":
			return state.step === "ask"
				? toInterpret(state, action.text, "quick_reply")
				: state;
		case "SKIP":
			return state.step === "ask"
				? {
						...state,
						...FRESH_READ,
						answer: "",
						mode: "skipped",
						step: "name",
					}
				: state;
		case "MIC_UNAVAILABLE":
			return state.step === "listen"
				? { ...state, listenFailed: action.reason, step: "type" }
				: state;
		case "DRAFT_CHANGE":
			return state.step === "type" ? { ...state, draft: action.text } : state;
		case "SEND": {
			const answer = state.draft.trim();
			if (state.step !== "type" || answer.length === 0) {
				return state;
			}
			// Back from the cards and sent unchanged: what was read and picked still stands. A read
			// that gave nothing, with nothing picked since, gets another try.
			return answer === state.answer &&
				state.read !== null &&
				(state.read !== "pick_list" ||
					CARDS.some((card) => answered(state.heard, card)))
				? { ...state, step: "heard" }
				: toInterpret(state, answer, "typed");
		}
		case "READ_DONE":
			return state.step === "interpret"
				? afterReading(state, action.reading)
				: state;
		case "READ_FAILED":
			return state.step === "interpret"
				? { ...state, read: "pick_list", step: "heard" }
				: state;
		case "LATE_SAFETY":
			return afterLateSafety(state, action.resources);
		case "STORE_CALL":
			return afterStoreCall(state, action.active);
		case "SAFETY_CONTINUE":
			return state.step === "safety"
				? { ...state, step: state.plusShown ? "done" : "name" }
				: state;
		case "PICK":
			return state.step === "heard"
				? { ...state, heard: pickChip(state.heard, action.chip) }
				: state;
		case "NEXT_CARD":
			return state.step === "heard" ? nextCard(state) : state;
		case "SKIP_CARD": {
			const card = CARDS[state.card];
			return state.step === "heard" && card
				? nextCard({ ...state, heard: cleared(state.heard, card) })
				: state;
		}
		case "BACK":
			return back(state);
		case "NAME_CHANGE":
			return state.step === "name"
				? { ...state, name: action.name.slice(0, DISPLAY_NAME_MAX_CODE_POINTS) }
				: state;
		case "KEEP_NAME": {
			const name = state.name.trim();
			if (state.step !== "name" || name.length === 0) {
				return state;
			}
			if (state.safetyRouted || state.plusShown) {
				return { ...state, name, step: "done" };
			}
			return action.entitled
				? { ...state, name, plusOutcome: "entitled", step: "done" }
				: { ...state, name, plusShown: true, step: "plus" };
		}
		case "PLUS_EXIT": {
			if (state.step !== "plus") {
				return state;
			}
			const exited = {
				...state,
				plusOutcome: state.plusOutcome ?? action.outcome,
			};
			if (!state.heldSafety) {
				return { ...exited, step: "done" };
			}
			return state.storeCalls > 0 ? exited : toSafety(exited, state.heldSafety);
		}
		case "PLUS_SAFETY_EXIT":
			return state.step === "plus"
				? {
						...state,
						heldSafety: null,
						plusOutcome: state.plusOutcome ?? action.outcome ?? "dismissed",
						safetyRouted: true,
						step: "done",
					}
				: state;
		case "COMPLETE_FAILED":
			if (state.step !== "done") {
				return state;
			}
			if (state.heldSafety) {
				return toSafety(state, state.heldSafety);
			}
			return {
				...state,
				step: state.plusShown && !state.safetyRouted ? "plus" : "name",
			};
		default:
			return state;
	}
}
