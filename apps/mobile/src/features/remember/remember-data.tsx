import { createContext, type ReactNode, use } from "react";
import type {
	DoNotRecordId,
	DoNotRecordRow,
	ForgetId,
	ForgottenRow,
	ItemId,
	More,
	Section,
} from "@/features/remember/remember-model";
import { useRemember } from "@/features/remember/use-remember";

export interface RememberScreenData {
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
		/** Forget a topic (#1081): its own screen, preview first. */
		openTopic: () => void;
		/** Read the next page of their items. */
		loadMore: () => void;
		/** Clear a do-not-record entry: Xolace may learn it again. */
		clearDoNotRecord: (id: DoNotRecordId) => void;
	};
	state: {
		/** Undefined while it loads. */
		list:
			| {
					personalMemory: boolean;
					sections: Section[];
					/** Older items still on the server, read a page at a time. */
					more: More;
					forgotten: ForgottenRow[];
					/** The do-not-record list, shown even with personal memory off. */
					doNotRecord: DoNotRecordRow[];
			  }
			| undefined;
		/** The row whose actions show; one at a time. */
		open: ItemId | null;
		/** The row being corrected, and the words so far. */
		editing: ItemId | null;
		draft: string;
		busy: boolean;
	};
}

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
