import { createContext, type ReactNode, use } from "react";
import { useKitTimer } from "./use-kit-timer";

export interface KitTimerScreenData {
	actions: {
		/** Leaves the timer: before it ends, stops it without counting. */
		close: () => void;
	};
	state: {
		done: boolean;
		leftMs: number;
		/** The kit item's name. */
		name: string;
		/** 0 to 1 through the run. */
		progress: number;
	};
}

const Context = createContext<KitTimerScreenData | null>(null);

export function KitTimerProvider({
	value,
	children,
}: {
	value: KitTimerScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function KitTimerData({
	children,
	minutes,
	name,
	toolId,
}: {
	children: ReactNode;
	minutes: number;
	name: string;
	toolId: string;
}) {
	return (
		<KitTimerProvider value={useKitTimer({ minutes, name, toolId })}>
			{children}
		</KitTimerProvider>
	);
}

export function useKitTimerScreen(): KitTimerScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useKitTimerScreen outside KitTimerData");
	}
	return value;
}
