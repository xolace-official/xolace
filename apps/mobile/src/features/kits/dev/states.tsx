import type { DevState } from "@/dev/dev-state";
import { FixtureKitPage } from "./fixture-kit-page";
import { TEAM_KIT, XOLACER_KIT } from "./fixtures";

const PAGE = { headerShown: true, title: "" };

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "kit",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{ isMaker: false, kit: TEAM_KIT, phase: "ready" }}
			/>
		),
		title: "Kit page: a team kit",
	},
	{
		id: "kit-xolacer",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{ isMaker: false, kit: XOLACER_KIT, phase: "ready" }}
			/>
		),
		title: "Kit page: a Xolacer's, unknown cover and item kind",
	},
	{
		id: "kit-yours",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{ isMaker: true, kit: XOLACER_KIT, phase: "ready" }}
			/>
		),
		title: "Kit page: your own kit",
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
];
