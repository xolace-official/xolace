import { useState } from "react";
import { View } from "react-native";
import type { DevState } from "@/dev/dev-state";
import { UpdateProvider } from "../update-data";
import { type KitUpdateState, toggled } from "../update-model";
import { UpdateScreen } from "../update-screen";
import { SUMMARY } from "./fixtures";

function FixtureUpdate({ state }: { state: KitUpdateState }) {
	const [useMakersFor, setUseMakersFor] = useState<readonly string[]>([]);
	return (
		<UpdateProvider
			value={{
				actions: {
					notNow: () => undefined,
					toggleMakers: (key) => setUseMakersFor(toggled(useMakersFor, key)),
					update: () => undefined,
				},
				state: state.phase === "ready" ? { ...state, useMakersFor } : state,
			}}
		>
			<View className="flex-1 justify-end pb-8">
				<UpdateScreen />
			</View>
		</UpdateProvider>
	);
}

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "kit-update",
		Screen: () => (
			<FixtureUpdate
				state={{
					phase: "ready",
					summary: SUMMARY,
					updating: false,
					useMakersFor: [],
				}}
			/>
		),
		title: "Kit update: one of each change, shared by link",
	},
	{
		id: "kit-update-names-only",
		Screen: () => (
			<FixtureUpdate
				state={{
					phase: "ready",
					summary: { ...SUMMARY, items: [], linkOnly: undefined },
					updating: false,
					useMakersFor: [],
				}}
			/>
		),
		title: "Kit update: only its name or cover",
	},
	{
		id: "kit-update-none",
		Screen: () => <FixtureUpdate state={{ phase: "none" }} />,
		title: "Kit update: nothing to update",
	},
];
