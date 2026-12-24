import { createContext, type ReactNode, use } from "react";
import { useYourKits } from "./use-your-kits";
import type {
	NumbersNotice,
	RemixNotice,
	ReviewNotice,
	YourKitsState,
} from "./your-kits-model";

export interface YourKitsScreenData {
	actions: {
		/** The shelf. */
		findAKit: () => void;
		/** Making a kit from the tools the offer names. */
		makeAKit: () => void;
		/** Making one from scratch: always there, whatever the offer does (#1239). */
		makeFromScratch: () => void;
		openKit: (kitId: string) => void;
		/** What a kit's newer version would change, from its badge (#1243). */
		openUpdate: (installId: string) => void;
	};
	/** Kits of theirs whose numbers are new, until they leave the screen (#1254). */
	numbers: readonly NumbersNotice[];
	/** Kits of theirs others made their own from, until they leave the screen. */
	remixed: readonly RemixNotice[];
	/** What the team decided on kits of theirs, until they leave the screen (#1244). */
	reviewed: readonly ReviewNotice[];
	state: YourKitsState;
}

const Context = createContext<YourKitsScreenData | null>(null);

export function YourKitsProvider({
	value,
	children,
}: {
	value: YourKitsScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function YourKitsData({ children }: { children: ReactNode }) {
	return <YourKitsProvider value={useYourKits()}>{children}</YourKitsProvider>;
}

export function useYourKitsScreen(): YourKitsScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useYourKitsScreen outside YourKitsData");
	}
	return value;
}
