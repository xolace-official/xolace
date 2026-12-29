import { createContext, type ReactNode, use } from "react";
import type { Waiting } from "../chat-model";
import type { RequestRow } from "./requests-model";
import { useRequest } from "./use-request";

export interface RequestScreenData {
	actions: {
		accept: () => void;
		/** Asks first. */
		block: () => void;
		close: () => void;
		/** Asks first. */
		decline: () => void;
		emailSupport: () => void;
		openHelp: () => void;
		report: () => void;
	};
	state:
		| Waiting
		/** Lapsed, answered, or never theirs to answer. */
		| { phase: "gone" }
		| {
				/** Their answer is on its way. */
				answering?: "accept" | "block" | "decline";
				/** Why they can't answer now: Xolace can't be reached. */
				needs?: string;
				phase: "ready";
				request: RequestRow;
		  };
}

const Context = createContext<RequestScreenData | null>(null);

export function RequestProvider({
	children,
	value,
}: {
	children: ReactNode;
	value: RequestScreenData;
}) {
	return <Context value={value}>{children}</Context>;
}

export function RequestData({
	children,
	requestId,
}: {
	children: ReactNode;
	requestId: string;
}) {
	return (
		<RequestProvider value={useRequest(requestId)}>{children}</RequestProvider>
	);
}

export function useRequestScreen(): RequestScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useRequestScreen outside RequestData");
	}
	return value;
}
