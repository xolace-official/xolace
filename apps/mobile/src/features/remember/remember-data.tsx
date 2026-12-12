import { createContext, type ReactNode, use } from "react";
import type {
	ForgetId,
	ItemId,
	Section,
} from "@/features/remember/remember-model";
import { useRemember } from "@/features/remember/use-remember";

/** A forget still inside its undo window, as the screen lists it. */
export type ForgottenRow = { id: ForgetId; text: string; daysLeft: string };

export type RememberScreenData = {
	state: {
		/** Undefined while it loads. */
		list:
			| {
					personalMemory: boolean;
					sections: Section[];
					forgotten: ForgottenRow[];
			  }
			| undefined;
		/** The row whose actions show; one at a time. */
		open: ItemId | null;
		/** The row being corrected, and the words so far. */
		editing: ItemId | null;
		draft: string;
		busy: boolean;
	};
	actions: {
		toggle: (id: ItemId) => void;
		confirm: (id: ItemId) => void;
		decline: (id: ItemId) => void;
		startCorrect: (id: ItemId, text: string) => void;
		setDraft: (text: string) => void;
		saveCorrect: () => void;
		cancelCorrect: () => void;
		forget: (id: ItemId) => void;
		undo: (id: ForgetId) => void;
		openPrivacy: () => void;
	};
};

const Context = createContext<RememberScreenData | null>(null);

export function RememberProvider({
	value,
	children,
}: {
	value: RememberScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function RememberData({ children }: { children: ReactNode }) {
	return <RememberProvider value={useRemember()}>{children}</RememberProvider>;
}

export function useRememberScreen(): RememberScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useRememberScreen outside RememberData");
	}
	return value;
}
