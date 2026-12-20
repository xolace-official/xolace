import { createContext, type ReactNode, use } from "react";
import { useReachOut } from "./use-reach-out";

export type ReachOutState =
	| { phase: "loading" }
	/** Kits are switched off. */
	| { phase: "closed" }
	| {
			phase: "ready";
			/** The people they've told Xolace about; none with memory off. */
			people: readonly { id: string; name: string }[];
			personalMemory: boolean;
			/** The maker's words for who goes here. */
			slot: string;
	  };

export interface ReachOutScreenData {
	actions: {
		/** Opens the phone's contact picker; the contact stays on this phone. */
		pickContact: () => void;
		pickPerson: (personItemId: string) => void;
	};
	state: ReachOutState;
}

const Context = createContext<ReachOutScreenData | null>(null);

export function ReachOutProvider({
	value,
	children,
}: {
	value: ReachOutScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function ReachOutData({
	children,
	installId,
	itemKey,
	slot,
}: {
	children: ReactNode;
	installId: string;
	itemKey: string;
	slot: string;
}) {
	return (
		<ReachOutProvider value={useReachOut({ installId, itemKey, slot })}>
			{children}
		</ReachOutProvider>
	);
}

export function useReachOutScreen(): ReachOutScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useReachOutScreen outside ReachOutData");
	}
	return value;
}
