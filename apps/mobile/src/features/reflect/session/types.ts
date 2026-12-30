import type { SessionErrorCode } from "@xolace/backend/shared";
import type { SessionMode } from "@/context/session-mode-context";
import type { Opening } from "@/features/reflect/reflect-model";
import type { Draft } from "@/lib/reflect-draft";

export type ReflectionStateName =
	| "idle"
	| "typing"
	| "typing-nudge"
	| "processing"
	| "mirror"
	| "clarify"
	| "gave-up"
	| "path-selection"
	| "escalation"
	| "error";

export type EntryType = "typed" | "scaffold" | "hybrid" | "voice";

export type FeedbackType = "not_quite" | "say_more";

export type MissReason =
	| "wrong_emotion"
	| "too_surface_level"
	| "close_but_not_quite"
	| "missed_the_main_thing";

export type ReflectionAction =
	| { type: "TAP_INPUT" }
	| { type: "DISMISS_TYPING" }
	| { type: "DISCARD_DRAFT" }
	| { type: "TEXT_CHANGE"; text: string }
	| { type: "TOGGLE_TEXTURE"; word: string }
	| { type: "SCAFFOLD_SUBMIT" }
	| { type: "PAUSE_TIMEOUT" }
	| { type: "RESUME_TYPING" }
	| { type: "SUBMIT" }
	| { type: "HOLD_SEND"; send: HeldSend }
	| { type: "THATS_IT" }
	| { type: "NOT_QUITE" }
	| { type: "SAY_MORE" }
	| { type: "MISS_REASON"; reason: MissReason }
	| { type: "CLARIFY_TEXT_CHANGE"; text: string }
	| { type: "RESET" }
	/** As if Reflect had just been opened: for another account, or back to a send on its way. */
	| { type: "REOPENED"; draft: Draft | null; sending: boolean }
	/** Their words never got there, and another session has the screen. */
	| { type: "SEND_KEPT" }
	| {
			type: "SESSION_ERROR";
			message: string;
			code?: SessionErrorCode;
			/** What the open session was sent, if it was. */
			rawInput?: string;
			/** Their words never got there. */
			sendFailed?: boolean;
	  }
	| {
			type: "SESSION_RESUMED";
			screen: ReflectionStateName;
			/** What the open session was sent, if it was. */
			rawInput?: string;
	  }
	| { type: "VOICE_START" }
	| { type: "VOICE_TRANSCRIPT"; text: string }
	| { type: "VOICE_APPEND"; text: string }
	| { type: "BACK_TO_MIRROR" }
	| { type: "CLEAR_TEXTURES" };

/** A send that waits to hear whether another session is open, as it was when they pressed it. */
export interface HeldSend {
	/** How long they had been writing. */
	inputDuration: number | undefined;
	mode: SessionMode;
	opening: Opening;
}

/** When writing started and how long the typing nudge held it, for the submit's telemetry. */
export interface TypingClock {
	froze: boolean;
	frozeAt: number | null;
	frozeMs: number | undefined;
	startedAt: number | null;
}

export interface ReflectionState {
	clarifyText: string;
	entryText: string;
	entryType: EntryType;
	errorCode: SessionErrorCode | null;
	errorMessage: string;
	heldSend: HeldSend | null;
	lastFeedbackType: FeedbackType | null;
	missReason: MissReason | null;
	screen: ReflectionStateName;
	selectedTextures: string[];
	typing: TypingClock;
	/** The words and picks aren't the open session's: it was found after they began writing. */
	unsent: boolean;
}
