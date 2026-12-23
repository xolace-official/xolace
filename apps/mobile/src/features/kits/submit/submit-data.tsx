import { createContext, type ReactNode, use } from "react";
import type { PartWords, ShelfKit } from "./shelf-words";
import type { Blocked, Consent, Consents, Start } from "./submit-model";
import { useSubmitKit } from "./use-submit-kit";

export type SubmitState =
	| { phase: "loading" | "failed" | "closed" }
	/** It can't go up now, and why. */
	| {
			/** `rejected`, and they may still ask for another look (#1245). */
			canAppeal?: boolean;
			/** Another name or campus alone would do. */
			creditHelps?: boolean;
			phase: "blocked";
			why: Blocked;
	  }
	| {
			campus: string | null;
			consents: Consents;
			firstName: string;
			/** What's still to do before it can be sent; null when nothing is. */
			left: string | null;
			phase: "ready";
			sending: boolean;
			shelf: ShelfKit;
			start: Omit<Start, "blocked">;
			/** Xolace couldn't look over its words here. */
			unread: boolean;
	  };

export interface SubmitScreenData {
	actions: {
		addBirthDate: () => void;
		/** Opens the note to the team about a rejection (#1245). */
		appeal: () => void;
		/** Send a decided version again, with another name or campus. */
		changeCredit: () => void;
		closeCare: () => void;
		/** The whole kit, in the maker. */
		editKit: () => void;
		retry: () => void;
		/** Their own words over a part that must change. */
		rewrite: (key: string, words: PartWords) => void;
		send: () => void;
		setCampus: (campus: string | null) => void;
		setFirstName: (name: string) => void;
		takeXolaces: (key: string) => void;
		toggleConsent: (one: Consent) => void;
	};
	/** Its words read as a crisis: the care sheet is open, and nothing went out. */
	care: boolean;
	state: SubmitState;
}

const Context = createContext<SubmitScreenData | null>(null);

export function SubmitProvider({
	value,
	children,
}: {
	value: SubmitScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function SubmitData({
	children,
	kitId,
}: {
	children: ReactNode;
	kitId: string;
}) {
	return (
		<SubmitProvider value={useSubmitKit(kitId)}>{children}</SubmitProvider>
	);
}

export function useSubmitScreen(): SubmitScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useSubmitScreen outside SubmitData");
	}
	return value;
}

/** The kit on screen, for parts that draw only once it has loaded. */
export function useKitForShelf(): Extract<SubmitState, { phase: "ready" }> {
	const { state } = useSubmitScreen();
	if (state.phase !== "ready") {
		throw new Error("useKitForShelf before the kit loaded");
	}
	return state;
}
