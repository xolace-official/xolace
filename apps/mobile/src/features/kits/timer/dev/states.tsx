import { router } from "expo-router";
import type { DevState } from "@/dev/dev-state";
import { KitTimerProvider } from "../timer-data";
import { KitTimerScreen } from "../timer-screen";

const NAME = "Ten minutes off, on a timer";

function FixtureTimer({ done, leftMs }: { done: boolean; leftMs: number }) {
	return (
		<KitTimerProvider
			value={{
				actions: { close: () => router.back() },
				state: {
					done,
					leftMs,
					name: NAME,
					phase: "running",
					progress: 1 - leftMs / 600_000,
				},
			}}
		>
			<KitTimerScreen />
		</KitTimerProvider>
	);
}

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "kit-timer-closed",
		Screen: () => (
			<KitTimerProvider
				value={{
					actions: { close: () => router.back() },
					state: { phase: "closed" },
				}}
			>
				<KitTimerScreen />
			</KitTimerProvider>
		),
		title: "Kit timer: kits off or not theirs",
	},
	{
		id: "kit-timer",
		Screen: () => <FixtureTimer done={false} leftMs={412_000} />,
		title: "Kit timer: running",
	},
	{
		id: "kit-timer-done",
		Screen: () => <FixtureTimer done leftMs={0} />,
		title: "Kit timer: time's up",
	},
];
