import { createContext, type ReactNode, use } from "react";
import { usePrimer } from "./use-primer";
import type { XolacerRoute } from "./use-xolacer";

export interface PrimerScreenData {
	actions: { close: () => void; openHelp: () => void; send: () => void };
	state: {
		/** Why it can't be sent now: Xolace can't be reached. */
		needs?: string;
		sending: boolean;
	};
}

const Context = createContext<PrimerScreenData | null>(null);

export function PrimerProvider({
	children,
	value,
}: {
	children: ReactNode;
	value: PrimerScreenData;
}) {
	return <Context value={value}>{children}</Context>;
}

export function PrimerData({
	children,
	route,
}: {
	children: ReactNode;
	route: XolacerRoute;
}) {
	return <PrimerProvider value={usePrimer(route)}>{children}</PrimerProvider>;
}

export function usePrimerScreen(): PrimerScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("usePrimerScreen outside PrimerData");
	}
	return value;
}
