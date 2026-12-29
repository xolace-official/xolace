import { createContext, type ReactNode, use } from "react";
import type { Waiting } from "../chat-model";
import type { Footer, Way } from "./ask-model";
import type { PageView } from "./page-model";
import { useXolacer, type XolacerRoute } from "./use-xolacer";

export interface XolacerScreenData {
	actions: {
		/** The first time, by way of the primer. */
		ask: () => void;
		/** Asks first. */
		block: () => void;
		close: () => void;
		edit: () => void;
		emailSupport: () => void;
		openChat: () => void;
		openHelp: () => void;
		report: () => void;
		/** Where a refusal leads. */
		take: (way: Way) => void;
	};
	state:
		| Waiting
		| { phase: "gone" }
		| {
				/** They are being blocked. */
				blocking?: boolean;
				footer: Footer;
				/** Why they can't be asked now: Xolace can't be reached. */
				needs?: string;
				phase: "ready";
				/** Their request is on its way. */
				sending: boolean;
				view: PageView;
		  };
}

const Context = createContext<XolacerScreenData | null>(null);

export function XolacerProvider({
	children,
	value,
}: {
	children: ReactNode;
	value: XolacerScreenData;
}) {
	return <Context value={value}>{children}</Context>;
}

export function XolacerData({
	children,
	route,
}: {
	children: ReactNode;
	route: XolacerRoute;
}) {
	return (
		<XolacerProvider value={useXolacer(route)}>{children}</XolacerProvider>
	);
}

export function useXolacerScreen(): XolacerScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useXolacerScreen outside XolacerData");
	}
	return value;
}
