import { createContext, type ReactNode, use } from "react";
import type { ShelfState } from "./shelf-model";
import { useShelf } from "./use-shelf";

export interface ShelfScreenData {
	actions: {
		getHelp: () => void;
		/** Null for All. */
		pickNeed: (slug: string | null) => void;
	};
	state: ShelfState;
}

const Context = createContext<ShelfScreenData | null>(null);

export function ShelfProvider({
	value,
	children,
}: {
	value: ShelfScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function ShelfData({ children }: { children: ReactNode }) {
	return <ShelfProvider value={useShelf()}>{children}</ShelfProvider>;
}

export function useShelfScreen(): ShelfScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useShelfScreen outside ShelfData");
	}
	return value;
}
