import type { DevState } from "@/dev/dev-state";
import { FixtureKitPage } from "./fixture-kit-page";
import { FixtureYourKits } from "./fixture-your-kits";
import {
	GONE_KIT,
	INSTALLED,
	TEAM_KIT,
	XOLACER_KIT,
	YOUR_INSTALLED,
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
		id: "kit-yours",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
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
			<FixtureYourKits state={{ installed: YOUR_INSTALLED, phase: "ready" }} />
		),
		title: "Your kits: two added",
	},
	{
		id: "your-kits-empty",
		options: { headerShown: true, title: "Your kits" },
		Screen: () => <FixtureYourKits state={{ installed: [], phase: "ready" }} />,
		title: "Your kits: none yet",
	},
];
