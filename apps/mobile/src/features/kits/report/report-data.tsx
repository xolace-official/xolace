import { createContext, type ReactNode, use } from "react";
import type { ReportChoice, ReportStep, ReportSurface } from "./report-model";
import { useReportKit } from "./use-report-kit";

export interface ReportSheetData {
	actions: {
		/** From what could hurt someone, to the five choices. */
		back: () => void;
		/** Closes the sheet: before it's sent, nothing was; after, the kit stays in sight. */
		close: () => void;
		/** Off their shelf for good, for them alone. */
		hide: () => void;
		pick: (choice: ReportChoice) => void;
	};
	state: { busy: boolean; step: ReportStep };
}

const Context = createContext<ReportSheetData | null>(null);

export function ReportProvider({
	children,
	value,
}: {
	children: ReactNode;
	value: ReportSheetData;
}) {
	return <Context value={value}>{children}</Context>;
}

export function ReportData({
	children,
	kit,
	surface,
}: {
	children: ReactNode;
	kit: { kitId?: string; shareId?: string };
	surface: ReportSurface;
}) {
	return (
		<ReportProvider value={useReportKit(kit, surface)}>
			{children}
		</ReportProvider>
	);
}

export function useReportSheet(): ReportSheetData {
	const value = use(Context);
	if (!value) {
		throw new Error("useReportSheet outside ReportData");
	}
	return value;
}
