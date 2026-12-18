import { createContext, type ReactNode, use } from "react";
import { useWidgetSetup } from "@/features/settings/widget/use-widget-setup";
import type { WidgetSetupView } from "@/features/settings/widget/widget-setup-model";

export interface WidgetSetup {
	actions: {
		/** Android: opens the launcher's "Add to home screen" sheet. */
		pin: () => void;
	};
	state: { view: WidgetSetupView };
}

const WidgetSetupContext = createContext<WidgetSetup | null>(null);

export function WidgetSetupProvider({
	value,
	children,
}: {
	value: WidgetSetup;
	children: ReactNode;
}) {
	return <WidgetSetupContext value={value}>{children}</WidgetSetupContext>;
}

export function WidgetSetupData({ children }: { children: ReactNode }) {
	return (
		<WidgetSetupProvider value={useWidgetSetup()}>
			{children}
		</WidgetSetupProvider>
	);
}

export function useWidgetSetupScreen(): WidgetSetup {
	const value = use(WidgetSetupContext);
	if (!value) {
		throw new Error(
			"useWidgetSetupScreen needs a WidgetSetupProvider above it"
		);
	}
	return value;
}
