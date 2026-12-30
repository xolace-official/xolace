import type { ChatReportReason } from "@xolace/backend/shared";
import { createContext, type ReactNode, use } from "react";
import type { ReportRoute } from "../paths";
import { useReport } from "./use-report";

export interface ReportScreenData {
	actions: {
		/** Blocks them too, as the report goes. */
		block: (on: boolean) => void;
		choose: (reason: ChatReportReason) => void;
		close: () => void;
		openHelp: () => void;
		/** Reports the person, where the message can't be any more. */
		reportThem: () => void;
		send: () => void;
		/** What happened, in their words. */
		write: (text: string) => void;
	};
	state:
		| { phase: "loading" }
		/** What it is about isn't theirs to open, or not any more. */
		| { body?: string; phase: "gone"; title: string }
		/** Nobody has the words any more. `them`: who can still be reported in the message's place. */
		| { body: string; phase: "not held"; them?: string; title: string }
		/** `also`: that they are blocked, where it would come as news. */
		| { also?: string; body: string; phase: "sent" }
		| {
				/** Absent once they have blocked them. `body`: what a block does. */
				block?: { body: string; on: boolean };
				/** All it needs is there. */
				canSend: boolean;
				/** How many more characters fit, near the end. */
				left?: string;
				line: string;
				name: string;
				/** Why it can't be sent now: Xolace can't be reached. */
				needs?: string;
				phase: "asking";
				reason?: ChatReportReason;
				reasons: { id: ChatReportReason; label: string }[];
				sending: boolean;
				text: string;
				title: string;
		  };
}

const Context = createContext<ReportScreenData | null>(null);

export function ReportProvider({
	children,
	value,
}: {
	children: ReactNode;
	value: ReportScreenData;
}) {
	return <Context value={value}>{children}</Context>;
}

export function ReportData({
	children,
	route,
}: {
	children: ReactNode;
	route: ReportRoute;
}) {
	return <ReportProvider value={useReport(route)}>{children}</ReportProvider>;
}

export function useReportScreen(): ReportScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useReportScreen outside ReportData");
	}
	return value;
}
