import type { DevState } from "@/dev/dev-state";
import { FixtureRemember } from "@/features/remember/dev/fixture-remember";
import {
	REMEMBER_CORRECTING,
	REMEMBER_EMPTY,
	REMEMBER_FORGOTTEN,
	REMEMBER_GUESS_OPEN,
	REMEMBER_LIST,
	REMEMBER_LOADING,
	REMEMBER_MEMORY_OFF,
} from "@/features/remember/dev/fixtures";

const OPTIONS = { title: "What Xolace remembers" };

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "list",
		options: OPTIONS,
		Screen: () => <FixtureRemember state={REMEMBER_LIST} />,
		title: "Remembers: told and guessed, two waiting",
	},
	{
		id: "guess-open",
		options: OPTIONS,
		Screen: () => <FixtureRemember state={REMEMBER_GUESS_OPEN} />,
		title: "Remembers: a guess tapped open",
	},
	{
		id: "correcting",
		options: OPTIONS,
		Screen: () => <FixtureRemember state={REMEMBER_CORRECTING} />,
		title: "Remembers: correcting an item",
	},
	{
		id: "forgotten",
		options: OPTIONS,
		Screen: () => <FixtureRemember state={REMEMBER_FORGOTTEN} />,
		title: "Remembers: one forgotten, 6 days to undo",
	},
	{
		id: "empty",
		options: OPTIONS,
		Screen: () => <FixtureRemember state={REMEMBER_EMPTY} />,
		title: "Remembers: nothing yet",
	},
	{
		id: "memory-off",
		options: OPTIONS,
		Screen: () => <FixtureRemember state={REMEMBER_MEMORY_OFF} />,
		title: "Remembers: personal memory off",
	},
	{
		id: "loading",
		options: OPTIONS,
		Screen: () => <FixtureRemember state={REMEMBER_LOADING} />,
		title: "Remembers: loading (Can't load offline)",
	},
];
