import { createContext, type ReactNode, use } from "react";
import {
	type KitTimerItem,
	kitTimerWaiting,
	useKitTimerItem,
	useKitTimerRun,
} from "./use-kit-timer";

export interface KitTimerScreenData {
	actions: {
		/** Leaves the timer: before it ends, stops it without counting. */
		close: () => void;
	};
	state:
		| { phase: "loading" }
		/** Kits are switched off, or the copy or item isn't theirs: nothing to run. */
		| { phase: "closed" }
		| {
				done: boolean;
				leftMs: number;
				/** The kit item's name. */
				name: string;
				phase: "running";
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

function RunningTimer({
	children,
	...item
}: KitTimerItem & { children: ReactNode; minutes: number; name: string }) {
	return (
		<KitTimerProvider value={useKitTimerRun(item)}>{children}</KitTimerProvider>
	);
}

/** Reads their timer item, then runs it for their minutes from the moment it arrives. */
export function KitTimerData({
	children,
	installId,
	itemKey,
}: KitTimerItem & { children: ReactNode }) {
	const item = useKitTimerItem({ installId, itemKey });
	if (!item) {
		return (
			<KitTimerProvider
				value={kitTimerWaiting(item === null ? "closed" : "loading")}
			>
				{children}
			</KitTimerProvider>
		);
	}
	return (
		<RunningTimer
			installId={installId}
			itemKey={itemKey}
			minutes={item.minutes}
			name={item.name}
		>
			{children}
		</RunningTimer>
	);
}

export function useKitTimerScreen(): KitTimerScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useKitTimerScreen outside KitTimerData");
	}
	return value;
}
