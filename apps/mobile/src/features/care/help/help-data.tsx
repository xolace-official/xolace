import { createContext, type ReactNode, use } from "react";
import type {
	HelpChoice,
	HelpView,
	LineView,
} from "@/features/care/help/help-model";
import { type HelpOptions, useHelp } from "@/features/care/help/use-help";

export interface HelpScreenData {
	actions: {
		choose: (choice: HelpChoice) => void;
		callEmergency: () => void;
		openLine: (line: LineView) => void;
		reportError: () => void;
	};
	state: {
		choice: HelpChoice;
		view: HelpView;
		lastUpdated: string;
		/** A line that couldn't open, said inline (help above the app lock); else null. */
		notice: string | null;
	};
}

const Context = createContext<HelpScreenData | null>(null);

export function HelpProvider({
	value,
	children,
}: {
	value: HelpScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function HelpData({
	children,
	...options
}: HelpOptions & { children: ReactNode }) {
	return <HelpProvider value={useHelp(options)}>{children}</HelpProvider>;
}

export function useHelpScreen(): HelpScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useHelpScreen outside HelpData");
	}
	return value;
}
