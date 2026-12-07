import type { DevState } from "@/dev/dev-state";
import { GiveProvider } from "../give-data";
import { GiveScreen } from "../give-screen";
import {
	GIVE_ACTIONS,
	GIVE_CARE,
	GIVE_CHECKING,
	GIVE_FIRST,
	GIVE_LOADING,
	GIVE_READY,
	GIVE_RECORDING,
	GIVE_REFUSED,
} from "./fixtures";

const OPTIONS = { title: "Give a gift" };

function FixtureGive({
	state,
	toGiven,
}: {
	state: typeof GIVE_FIRST;
	toGiven?: string;
}) {
	return (
		<GiveProvider value={{ actions: GIVE_ACTIONS, state }}>
			<GiveScreen toGiven={toGiven} />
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
		id: "give-to-given",
		options: OPTIONS,
		Screen: () => <FixtureGive state={GIVE_READY} toGiven="fixture" />,
		title: "Give a gift, opened from a claimed gift's push",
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
		id: "give-checking",
		options: OPTIONS,
		Screen: () => <FixtureGive state={GIVE_CHECKING} />,
		title: "Give a gift, checking its name and note",
	},
	{
		id: "give-refused",
		options: OPTIONS,
		Screen: () => <FixtureGive state={GIVE_REFUSED} />,
		title: "Give a gift, its note given back to edit",
	},
	{
		id: "give-care",
		options: OPTIONS,
		Screen: () => <FixtureGive state={GIVE_CARE} />,
		title: "Give a gift, its note read as a crisis",
	},
	{
		id: "give-loading",
		options: OPTIONS,
		Screen: () => <FixtureGive state={GIVE_LOADING} />,
		title: "Give a gift while the list loads",
	},
];
