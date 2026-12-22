import { createContext, type ReactNode, use } from "react";
import { timerStart } from "./timer-model";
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
}: KitTimerItem & {
	children: ReactNode;
	minutes: number;
	name: string;
	sayable?: string;
}) {
	return (
		<KitTimerProvider value={useKitTimerRun(item)}>{children}</KitTimerProvider>
	);
}

/**
 * Runs their timer item. It starts at once from what the kit page passed
 * (`start`), so it runs offline; with nothing passed it waits for the server
 * read. A read that answers kits off, not theirs or no timer closes it.
 */
export function KitTimerData({
	children,
	installId,
	itemKey,
	start,
}: KitTimerItem & {
	children: ReactNode;
	start: { minutes: number; name: string } | null;
}) {
	const read = useKitTimerItem({ installId, itemKey });
	const run = timerStart(start, read);
	if (run.phase !== "run") {
		return (
			<KitTimerProvider value={kitTimerWaiting(run.phase)}>
				{children}
			</KitTimerProvider>
		);
	}
	return (
		<RunningTimer
			installId={installId}
			itemKey={itemKey}
			minutes={run.minutes}
			name={run.name}
			sayable={read?.sayable}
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
