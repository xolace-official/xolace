import { WIDGET_SETUP_COPY as C } from "@/features/settings/widget/copy";

export type SetupPlatform = "ios" | "android";

/** Whether a Xolace widget is placed; undefined until the device has said. */
export type Placed = boolean | undefined;

/** Settings' Widget row: says so once a widget is placed, else nothing. */
export const widgetRowValue = (placed: Placed): string | undefined =>
	placed ? C.row.placed : undefined;

export type StepGroup = {
	id: "home" | "lock";
	title: string;
	steps: readonly string[];
};

export type WidgetSetupView = {
	/** Said when a widget is already placed: it's there, and how to add another. */
	placed: { title: string; sub: string } | null;
	/** Android with a launcher that has the sheet: the "Add to home screen" button. */
	pin: boolean;
	groups: readonly StepGroup[];
	/** iOS only: a placed widget can be pinned to one fact or today's quote. */
	pinnedNote: string | null;
};

/**
 * What the Widget page shows. iOS has no way for an app to add a widget, so
 * it's always the steps (home screen and lock screen). Android opens the
 * launcher's own sheet where it can, with the steps under it in case the
 * launcher doesn't show it; where it can't, only the steps.
 */
export function widgetSetupView(input: {
	platform: SetupPlatform;
	placed: Placed;
	canPin: boolean;
}): WidgetSetupView {
	const { platform, placed, canPin } = input;
	const placedLine = placed
		? { sub: C.placed.another[platform], title: C.placed.title }
		: null;
	if (platform === "android") {
		return {
			groups: [
				{
					id: "home",
					steps: C.steps.android.home,
					title: canPin ? C.steps.android.byHand : C.steps.android.title,
				},
			],
			pin: canPin,
			pinnedNote: null,
			placed: placedLine,
		};
	}
	return {
		groups: [
			{ id: "home", steps: C.steps.ios.home, title: C.steps.ios.homeTitle },
			{ id: "lock", steps: C.steps.ios.lock, title: C.steps.ios.lockTitle },
		],
		pin: false,
		pinnedNote: C.pinned,
		placed: placedLine,
	};
}
