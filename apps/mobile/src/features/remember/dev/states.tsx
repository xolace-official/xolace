import type { DevState } from "@/dev/dev-state";
import { FixtureRemember } from "@/features/remember/dev/fixture-remember";
import {
	REMEMBER_CORRECTING,
	REMEMBER_DO_NOT_RECORD,
	REMEMBER_EMPTY,
	REMEMBER_FORGOTTEN,
	REMEMBER_GUESS_OPEN,
	REMEMBER_LIST,
	REMEMBER_LOADING,
	REMEMBER_LOADING_MORE,
	REMEMBER_MEMORY_OFF,
	REMEMBER_MORE,
} from "@/features/remember/dev/fixtures";
import {
	FixtureTopic,
	TOPIC_ASKING,
	TOPIC_LOADING,
	TOPIC_NOTHING,
	TOPIC_NOTHING_NAMED,
	TOPIC_OFFLINE,
	TOPIC_ONE_UNTICKED,
	TOPIC_PREVIEW,
} from "@/features/remember/dev/topic-fixtures";

const OPTIONS = { title: "What Xolace remembers" };
const TOPIC = { title: "Forget a topic" };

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
	{
		id: "more",
		options: OPTIONS,
		Screen: () => <FixtureRemember state={REMEMBER_MORE} />,
		title: "Remembers: more on the server, Show more",
	},
	{
		id: "loading-more",
		options: OPTIONS,
		Screen: () => <FixtureRemember state={REMEMBER_LOADING_MORE} />,
		title: "Remembers: the next page loading",
	},
	{
		id: "do-not-record",
		options: OPTIONS,
		Screen: () => <FixtureRemember state={REMEMBER_DO_NOT_RECORD} />,
		title: "Remembers: the do-not-record list",
	},
	{
		id: "topic-asking",
		options: TOPIC,
		Screen: () => <FixtureTopic state={TOPIC_ASKING} />,
		title: "Forget a topic: asking",
	},
	{
		id: "topic-loading",
		options: TOPIC,
		Screen: () => <FixtureTopic state={TOPIC_LOADING} />,
		title: "Forget a topic: loading the preview (Can't load offline)",
	},
	{
		id: "topic-preview",
		options: TOPIC,
		Screen: () => <FixtureTopic state={TOPIC_PREVIEW} />,
		title: "Forget a topic: two items will go",
	},
	{
		id: "topic-unticked",
		options: TOPIC,
		Screen: () => <FixtureTopic state={TOPIC_ONE_UNTICKED} />,
		title: "Forget a topic: one unticked, it stays",
	},
	{
		id: "topic-nothing",
		options: TOPIC,
		Screen: () => <FixtureTopic state={TOPIC_NOTHING} />,
		title: "Forget a topic: nothing about it, never learn it",
	},
	{
		id: "topic-nothing-named",
		options: TOPIC,
		Screen: () => <FixtureTopic state={TOPIC_NOTHING_NAMED} />,
		title: "Forget a topic: names nothing",
	},
	{
		id: "topic-offline",
		options: TOPIC,
		Screen: () => <FixtureTopic state={TOPIC_OFFLINE} />,
		title: "Forget a topic: offline, confirm waits",
	},
];
