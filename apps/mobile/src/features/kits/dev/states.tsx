import type { DevState } from "@/dev/dev-state";
import { FixtureKitPage } from "./fixture-kit-page";
import { FixtureYourKits } from "./fixture-your-kits";
import {
	FILLED_CONTACTS,
	GONE_KIT,
	INSTALLED,
	INSTALLED_FILLED,
	INSTALLED_PERSON,
	INSTALLED_REMOVED,
	MAKE_OFFER,
	REMIX_KIT,
	TEAM_KIT,
	XOLACER_KIT,
	YOUR_INSTALLED,
	YOUR_MADE,
} from "./fixtures";

const PAGE = { headerShown: true, title: "" };

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "kit",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					contacts: {},
					installed: null,
					isMaker: false,
					kit: TEAM_KIT,
					phase: "ready",
				}}
			/>
		),
		title: "Kit page: a team kit",
	},
	{
		id: "kit-xolacer",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					contacts: {},
					installed: null,
					isMaker: false,
					kit: XOLACER_KIT,
					phase: "ready",
				}}
			/>
		),
		title: "Kit page: a Xolacer's, unknown cover and item kind",
	},
	{
		id: "kit-remix",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					contacts: {},
					installed: INSTALLED,
					isMaker: false,
					kit: REMIX_KIT,
					phase: "ready",
				}}
			/>
		),
		title: "Kit page: a remix, added, with its maker's piece",
	},
	{
		id: "kit-yours",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					contacts: {},
					installed: null,
					isMaker: true,
					kit: XOLACER_KIT,
					phase: "ready",
				}}
			/>
		),
		title: "Kit page: your own kit",
	},
	{
		id: "kit-installed",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					contacts: {},
					installed: INSTALLED,
					isMaker: false,
					kit: GONE_KIT,
					phase: "ready",
				}}
			/>
		),
		title: "Kit page: added, with an exercise that's gone",
	},
	{
		id: "kit-filled",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					contacts: FILLED_CONTACTS,
					installed: INSTALLED_FILLED,
					isMaker: false,
					kit: TEAM_KIT,
					phase: "ready",
				}}
			/>
		),
		title: "Kit page: added, 25 min timer, a contact in the slot",
	},
	{
		id: "kit-person",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					contacts: {},
					installed: INSTALLED_PERSON,
					isMaker: false,
					kit: TEAM_KIT,
					phase: "ready",
				}}
			/>
		),
		title: "Kit page: added, one of their people in the slot",
	},
	{
		id: "kit-removed-item",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					contacts: {},
					installed: INSTALLED_REMOVED,
					isMaker: false,
					kit: TEAM_KIT,
					phase: "ready",
				}}
			/>
		),
		title: "Kit page: added, first item removed (Add it back)",
	},
	{
		id: "kit-removing-item",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					changing: { itemKey: "i2", kind: "remove" },
					contacts: {},
					installed: INSTALLED_REMOVED,
					isMaker: false,
					kit: TEAM_KIT,
					phase: "ready",
				}}
			/>
		),
		title: "Kit page: removing an item (the rest wait)",
	},
	{
		id: "kit-closed",
		options: PAGE,
		Screen: () => <FixtureKitPage state={{ phase: "closed" }} />,
		title: "Kit page: no longer available",
	},
	{
		id: "kit-loading",
		options: PAGE,
		Screen: () => <FixtureKitPage state={{ phase: "loading" }} />,
		title: "Kit page: loading",
	},
	{
		id: "your-kits",
		options: { headerShown: true, title: "Your kits" },
		Screen: () => (
			<FixtureYourKits
				remixed={[{ kitName: "First week on campus", times: 1 }]}
				state={{
					installed: YOUR_INSTALLED,
					made: YOUR_MADE,
					offer: null,
					phase: "ready",
				}}
			/>
		),
		title: "Your kits: one made and remixed by someone, two added",
	},
	{
		id: "your-kits-empty",
		options: { headerShown: true, title: "Your kits" },
		Screen: () => (
			<FixtureYourKits
				state={{ installed: [], made: [], offer: MAKE_OFFER, phase: "ready" }}
			/>
		),
		title: "Your kits: none yet, offered to make one",
	},
];
