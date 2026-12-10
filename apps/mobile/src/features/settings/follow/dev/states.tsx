import { themeVariant } from "@/design/themes";
import type { DevState } from "@/dev/dev-state";
import { FixtureFollow } from "@/features/settings/follow/dev/fixture-follow";

const OPTIONS = { title: "Follow & Support" };
const DEFAULT_DARK = themeVariant("default", "dark");

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "follow-top",
		options: OPTIONS,
		Screen: () => <FixtureFollow />,
		title: "Follow & Support, top (render 34)",
	},
	{
		id: "follow-scrolled",
		options: OPTIONS,
		Screen: () => <FixtureFollow atEnd />,
		title: "Follow & Support, scrolled to the socials (render 35)",
	},
	{
		id: "follow-dark",
		options: OPTIONS,
		Screen: () => <FixtureFollow theme={DEFAULT_DARK} />,
		title: "Follow & Support, dark (render 38)",
	},
];
