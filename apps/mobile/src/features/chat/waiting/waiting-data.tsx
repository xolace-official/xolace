import { createContext, type ReactNode, use } from "react";
import { useWaiting } from "./use-waiting";
import type { StripRow, sheetOf } from "./waiting-model";

export interface WaitingScreenData {
	actions: {
		close: () => void;
		findOthers: () => void;
		/** That Xolacer's page. */
		seePage: () => void;
	};
	state:
		| { phase: "loading" }
		| { phase: "ready"; row: StripRow; says: ReturnType<typeof sheetOf> };
}

const Context = createContext<WaitingScreenData | null>(null);

export function WaitingProvider({
	children,
	value,
}: {
	children: ReactNode;
	value: WaitingScreenData;
}) {
	return <Context value={value}>{children}</Context>;
}

export function WaitingData({
	children,
	requestId,
}: {
	children: ReactNode;
	requestId: string;
}) {
	return (
		<WaitingProvider value={useWaiting(requestId)}>{children}</WaitingProvider>
	);
}

export function useWaitingScreen(): WaitingScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useWaitingScreen outside WaitingData");
	}
	return value;
}
