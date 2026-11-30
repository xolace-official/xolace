import { themeVariant } from "@/design/themes";
import type { DevState } from "@/dev/dev-state";
import { FixtureWidgetSetup } from "@/features/settings/widget/dev/fixture-widget-setup";
import {
	SETUP_ANDROID_PIN,
	SETUP_ANDROID_PLACED,
	SETUP_ANDROID_STEPS,
	SETUP_IOS,
	SETUP_IOS_16,
	SETUP_IOS_PLACED,
} from "@/features/settings/widget/dev/fixtures";

const OPTIONS = { title: "Widget" };
const DEFAULT_DARK = themeVariant("default", "dark");

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "widget-ios",
		options: OPTIONS,
		Screen: () => <FixtureWidgetSetup state={SETUP_IOS} />,
		title: "Widget, iOS steps",
	},
	{
		id: "widget-ios-placed",
		options: OPTIONS,
		Screen: () => <FixtureWidgetSetup state={SETUP_IOS_PLACED} />,
		title: "Widget, iOS, one already placed",
	},
	{
		id: "widget-ios-16",
		options: OPTIONS,
		Screen: () => <FixtureWidgetSetup state={SETUP_IOS_16} />,
		title: "Widget, iOS 16 (no widget yet)",
	},
	{
		id: "widget-android-pin",
		options: OPTIONS,
		Screen: () => <FixtureWidgetSetup state={SETUP_ANDROID_PIN} />,
		title: "Widget, Android with Add to home screen",
	},
	{
		id: "widget-android-steps",
		options: OPTIONS,
		Screen: () => <FixtureWidgetSetup state={SETUP_ANDROID_STEPS} />,
		title: "Widget, Android launcher without the sheet",
	},
	{
		id: "widget-android-placed",
		options: OPTIONS,
		Screen: () => <FixtureWidgetSetup state={SETUP_ANDROID_PLACED} />,
		title: "Widget, Android, one already placed",
	},
	{
		id: "widget-dark",
		options: OPTIONS,
		Screen: () => <FixtureWidgetSetup state={SETUP_IOS} theme={DEFAULT_DARK} />,
		title: "Widget, dark",
	},
];
