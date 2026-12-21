import { View } from "react-native";
import type { DevState } from "@/dev/dev-state";
import type { ReachOutState } from "../reach-out-data";
import { ReachOutProvider } from "../reach-out-data";
import { ReachOutScreen } from "../reach-out-screen";

const SLOT = "A friend on your course";

function FixtureReachOut({ state }: { state: ReachOutState }) {
	return (
		<ReachOutProvider
			value={{
				actions: { pickContact: () => undefined, pickPerson: () => undefined },
				state,
			}}
		>
			<View className="flex-1 justify-end pb-8">
				<ReachOutScreen />
			</View>
		</ReachOutProvider>
	);
}

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "kit-reach-out",
		Screen: () => (
			<FixtureReachOut
				state={{
					people: [
						{ id: "p1", name: "Their sister is Ama." },
						{ id: "p2", name: "Kofi, from my course" },
					],
					personalMemory: true,
					phase: "ready",
					slot: SLOT,
				}}
			/>
		),
		title: "Reach out: two of their people",
	},
	{
		id: "kit-reach-out-memory-off",
		Screen: () => (
			<FixtureReachOut
				state={{
					people: [],
					personalMemory: false,
					phase: "ready",
					slot: SLOT,
				}}
			/>
		),
		title: "Reach out: memory off, contacts only",
	},
];
