import { createContext, type ReactNode, use } from "react";
import type { NextStep } from "../use-next-step";
import { useToolSheetData } from "./use-tool-sheet";

export interface ToolSheet {
	actions: {
		/** I'll do it: kept as used now, so the next check-in can credit it. */
		start: () => void;
		notNow: () => void;
	};
	state: {
		/** The tool, as the check-in offered it; null once it can't be read. */
		tool: NonNullable<NextStep>["tool"] | null;
		loading: boolean;
		starting: boolean;
	};
}

const ToolSheetContext = createContext<ToolSheet | null>(null);

export function ToolSheetProvider({
	value,
	children,
}: {
	value: ToolSheet;
	children: ReactNode;
}) {
	return <ToolSheetContext value={value}>{children}</ToolSheetContext>;
}

export function useToolSheet(): ToolSheet {
	const value = use(ToolSheetContext);
	if (!value) {
		throw new Error("useToolSheet needs a ToolSheetProvider above it");
	}
	return value;
}

export function ToolSheetData({ children }: { children: ReactNode }) {
	return (
		<ToolSheetProvider value={useToolSheetData()}>{children}</ToolSheetProvider>
	);
}
