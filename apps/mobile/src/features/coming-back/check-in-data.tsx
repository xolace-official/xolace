import type { ReactNode } from "react";
import { createContext, use } from "react";
import type { CheckInAnswer, WaitingCard } from "./coming-back-model";
import type { Answer, Place } from "./copy";
import { useCheckInData } from "./use-check-in";
import type { MoveState } from "./use-event-move";
import type { NextStep } from "./use-next-step";

export type CheckIn = {
	state: {
		card: WaitingCard | null;
		/** A linked card still loading: draw the page, don't close for want of it. */
		loading: boolean;
		question: string;
		/** The anchor's answers, in order; Let it out is always added after them. */
		answers: readonly CheckInAnswer[];
		/** The answer tapped, for its label and its card. */
		chosen: CheckInAnswer | null;
		/** How the tapped answer reads (or vent): it picks the next step. */
		picked: Answer | null;
		careful: boolean;
		note: string;
		share: boolean;
		saving: boolean;
		nod: string | null;
		reduced: boolean;
		/**
		 * It got moved, while the event's check-in offers it (#1111). Still set
		 * once an answer is picked: the pill fades with the question then.
		 */
		move: MoveState | null;
		/**
		 * What memory adds to a not-good answer's next step (#1108): their
		 * tool first, then Talk it through and Let it out. Null: today's steps.
		 */
		nextStep: NextStep;
		/** The server still deciding the next step: hold the step back. */
		stepLoading: boolean;
	};
	actions: {
		pick: (answer: CheckInAnswer) => void;
		vent: () => void;
		resources: () => void;
		go: (place: Place) => void;
		setNote: (note: string) => void;
		setShare: (share: boolean) => void;
		done: () => void;
		close: () => void;
		leaving: () => void;
		openMove: () => void;
		closeMove: () => void;
		/** Moves the event to a `YYYY-MM-DD` day. */
		move: (day: string) => void;
		/** The next step's tool: its sheet (#1108). */
		openTool: () => void;
		/** Talk it through: a talk that starts knowing the check-in. */
		talk: () => void;
		/** Let it out, once answered: voice vent. */
		letItOut: () => void;
	};
};

const CheckInContext = createContext<CheckIn | null>(null);

export function CheckInProvider({
	value,
	children,
}: {
	value: CheckIn;
	children: ReactNode;
}) {
	return <CheckInContext value={value}>{children}</CheckInContext>;
}

export function useCheckIn(): CheckIn {
	const value = use(CheckInContext);
	if (!value) {
		throw new Error("useCheckIn outside CheckInData");
	}
	return value;
}

export function CheckInData({ children }: { children: ReactNode }) {
	return <CheckInProvider value={useCheckInData()}>{children}</CheckInProvider>;
}
