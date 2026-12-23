import { useState } from "react";
import { View } from "react-native";
import type { DevState } from "@/dev/dev-state";
import { UpdateProvider } from "../update-data";
import { type KitUpdateState, toggled } from "../update-model";
import { UpdateScreen } from "../update-screen";
import { SUMMARY } from "./fixtures";

function FixtureUpdate({ state }: { state: KitUpdateState }) {
	const [makersFor, setMakersFor] = useState<readonly string[]>([]);
	return (
		<UpdateProvider
			value={{
				actions: {
					notNow: () => undefined,
					toggleMakers: (key) => setMakersFor(toggled(makersFor, key)),
					update: () => undefined,
				},
				state: state.phase === "ready" ? { ...state, makersFor } : state,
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
					makersFor: [],
					phase: "ready",
					summary: SUMMARY,
					updating: false,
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
					makersFor: [],
					phase: "ready",
					summary: { ...SUMMARY, items: [], linkOnly: undefined },
					updating: false,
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
