import { createContext, type ReactNode, use } from "react";
import type { Waiting } from "../chat-model";
import type { Way } from "./ask-model";
import type { Roster, RosterCard } from "./roster-model";
import { type RosterRoute, useRoster } from "./use-roster";

export interface RosterScreenData {
	actions: {
		/** A tag, or null for everyone. */
		choose: (slug: string | null) => void;
		close: () => void;
		emailSupport: () => void;
		open: (id: RosterCard["id"]) => void;
		openHelp: () => void;
		/** Where a refusal leads. */
		take: (way: Way) => void;
	};
	state:
		| Waiting
		| ({
				/** Xolace can't be reached. */
				connecting: boolean;
				phase: "ready";
		  } & Roster);
}

const Context = createContext<RosterScreenData | null>(null);

export function RosterProvider({
	children,
	value,
}: {
	children: ReactNode;
	value: RosterScreenData;
}) {
	return <Context value={value}>{children}</Context>;
}

export function RosterData({
	children,
	route,
}: {
	children: ReactNode;
	route: RosterRoute;
}) {
	return <RosterProvider value={useRoster(route)}>{children}</RosterProvider>;
}

export function useRosterScreen(): RosterScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useRosterScreen outside RosterData");
	}
	return value;
}
