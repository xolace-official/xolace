import { themeVariant } from "@/design/themes";
import type { DevState } from "@/dev/dev-state";
import { FixturePlusCredits } from "@/features/settings/plus-credits/dev/fixture-plus-credits";
import {
	STATE_ARRIVED,
	STATE_BUYING,
	STATE_FREE,
	STATE_LOADING,
	STATE_NO_PACKS,
	STATE_PLUS,
	STATE_PLUS_ENDING,
	STATE_PLUS_WAITING,
	STATE_RESTORING,
	STATE_SETTLING,
} from "@/features/settings/plus-credits/dev/fixtures";

const OPTIONS = { title: "Plus & credits" };
const DEFAULT_DARK = themeVariant("default", "dark");

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "plus-credits-free",
		options: OPTIONS,
		Screen: () => <FixturePlusCredits state={STATE_FREE} />,
		title: "Plus & credits, free",
	},
	{
		id: "plus-credits-plus",
		options: OPTIONS,
		Screen: () => <FixturePlusCredits state={STATE_PLUS} />,
		title: "Plus & credits, Xolace+ yearly with activity",
	},
	{
		id: "plus-credits-plus-ending",
		options: OPTIONS,
		Screen: () => <FixturePlusCredits state={STATE_PLUS_ENDING} />,
		title: "Plus & credits, Xolace+ that won't renew",
	},
	{
		id: "plus-credits-plus-waiting",
		options: OPTIONS,
		Screen: () => <FixturePlusCredits state={STATE_PLUS_WAITING} />,
		title: "Plus & credits, gifted Xolace+ months waiting",
	},
	{
		id: "plus-credits-loading",
		options: OPTIONS,
		Screen: () => <FixturePlusCredits state={STATE_LOADING} />,
		title: "Plus & credits, loading",
	},
	{
		id: "plus-credits-settling",
		options: OPTIONS,
		Screen: () => <FixturePlusCredits state={STATE_SETTLING} />,
		title: "Plus & credits, a talk settling",
	},
	{
		id: "plus-credits-no-packs",
		options: OPTIONS,
		Screen: () => <FixturePlusCredits state={STATE_NO_PACKS} />,
		title: "Plus & credits, no packs and no activity",
	},
	{
		id: "plus-credits-buying",
		options: OPTIONS,
		Screen: () => <FixturePlusCredits state={STATE_BUYING} />,
		title: "Plus & credits, buying a pack",
	},
	{
		id: "plus-credits-arrived",
		options: OPTIONS,
		Screen: () => <FixturePlusCredits state={STATE_ARRIVED} />,
		title: "Plus & credits, pack arrived",
	},
	{
		id: "plus-credits-restoring",
		options: OPTIONS,
		Screen: () => <FixturePlusCredits state={STATE_RESTORING} />,
		title: "Plus & credits, restoring",
	},
	{
		id: "plus-credits-dark",
		options: OPTIONS,
		Screen: () => (
			<FixturePlusCredits state={STATE_PLUS} theme={DEFAULT_DARK} />
		),
		title: "Plus & credits, dark",
	},
];
