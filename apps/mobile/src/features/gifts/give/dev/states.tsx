import type { DevState } from "@/dev/dev-state";
import { GiveProvider } from "../give-data";
import { GiveScreen } from "../give-screen";
import {
	GIVE_ACTIONS,
	GIVE_FIRST,
	GIVE_LOADING,
	GIVE_READY,
	GIVE_RECORDING,
} from "./fixtures";

const OPTIONS = { title: "Give a gift" };

function FixtureGive({ state }: { state: typeof GIVE_FIRST }) {
	return (
		<GiveProvider value={{ actions: GIVE_ACTIONS, state }}>
			<GiveScreen />
		</GiveProvider>
	);
}

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "give-first",
		options: OPTIONS,
		Screen: () => <FixtureGive state={GIVE_FIRST} />,
		title: "Give a gift, none given yet",
	},
	{
		id: "give-recording",
		options: OPTIONS,
		Screen: () => <FixtureGive state={GIVE_RECORDING} />,
		title: "Give a gift, making the gift just bought",
	},
	{
		id: "give-ready",
		options: OPTIONS,
		Screen: () => <FixtureGive state={GIVE_READY} />,
		title: "Give a gift, its code and link ready",
	},
	{
		id: "give-loading",
		options: OPTIONS,
		Screen: () => <FixtureGive state={GIVE_LOADING} />,
		title: "Give a gift while the list loads",
	},
];
