import type { Id } from "@xolace/backend/dataModel";
import type { ReactNode } from "react";
import { createContext, use } from "react";
import type { CheckInAnswer, WaitingCard } from "./coming-back-model";
import type { Answer, Place } from "./copy";
import { useCheckInData } from "./use-check-in";
import type { MoveState } from "./use-event-move";
import type { NextStep } from "./use-next-step";
import type { WhatHelped } from "./use-what-helped";

export interface CheckIn {
	actions: {
		pick: (answer: CheckInAnswer) => void;
		vent: () => void;
		resources: () => void;
		go: (place: Place) => void;
		setNote: (note: string) => void;
		setShare: (share: boolean) => void;
		done: () => void;
		close: () => void;
		/** Don't check in about this, on a moment's check-in (#1249). */
		decline: () => void;
		leaving: () => void;
		openMove: () => void;
		closeMove: () => void;
		/** Moves the event to a `YYYY-MM-DD` day. */
		move: (day: string) => void;
		/** The next step's tool: its sheet (#1108). */
		openTool: () => void;
		/** The kit item offered to try (#1251): its place on their kit's page. */
		tryKitItem: () => void;
		/** Talk it through: a talk that starts knowing the check-in. */
		talk: () => void;
		/** Let it out, once answered: voice vent. */
		letItOut: () => void;
		/** What helped?: one of their tools (#1109). */
		pickHelped: (toolId: Id<"memory_items">) => void;
		/** Undo on "I'll remember that … helped.": the pick goes. */
		undoHelped: () => void;
		/** Something else…: their own words. */
		openElse: () => void;
		/** Undo on "I'll remember that…": forgets what their words kept. */
		forgetHelped: () => void;
	};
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
		/** A moment's check-in, not yet answered: it can be declined (#1249). */
		declinable: boolean;
		/** Checking in for an event check-in's card, else Checking back in. */
		eyebrow: string;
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
		/** Talk it through tapped, waiting for the answer to be saved. */
		talking: boolean;
		/**
		 * What memory adds to What helped? after a good answer (#1109): their
		 * tools as choices, Something else…, and what Xolace keeps from either.
		 * Null: today's step.
		 */
		helped: {
			view: WhatHelped;
			/** A pick, an undo or their words on the way: hold the taps. */
			busy: boolean;
			/** Something else… tapped: the note field shows. */
			elseOpen: boolean;
			/** Their words went: the note stays as sent, even offline. */
			told: boolean;
		};
	};
}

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
