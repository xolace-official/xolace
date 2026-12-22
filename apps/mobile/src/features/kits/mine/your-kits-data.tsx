import { createContext, type ReactNode, use } from "react";
import { useYourKits } from "./use-your-kits";
import type { YourKitsState } from "./your-kits-model";

export interface YourKitsScreenData {
	actions: {
		/** Explore, where the shelf is. */
		findAKit: () => void;
		/** Making a kit from the tools the offer names. */
		makeAKit: () => void;
		openKit: (kitId: string) => void;
	};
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
