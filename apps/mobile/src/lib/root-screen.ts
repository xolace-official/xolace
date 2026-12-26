import type { NativeStackNavigationOptions } from "expo-router";

export interface ScreenContext {
	readonly background: string;
	readonly liquidGlass: boolean;
	readonly reducedMotion: boolean;
	readonly surface: string;
}

/**
 * Screenshots and screen recording of a root screen while the app lock is on (#1141).
 * - `blocked`: blocked while it shows, alone or beneath a sheet. The user's own words.
 * - `follows`: blocks only what shows beneath it: a sheet over Talk is blocked, and so is
 *   a full screen opened straight from Talk while it's open (Talk shows as it slides or is
 *   swiped back). A second full screen above that isn't.
 * - `allowed`: never blocked, even over a blocked screen: crisis help and share screens.
 * With the lock off, nothing is ever blocked. Only routes of the (protected) stack choose, and
 * those of the chats that open offline (`features/chat/saved/screens.ts`): a screen inside
 * another nested stack (settings' pages, a tab's, crisis resources') has no entry, so it can't
 * be blocked.
 */
export type LockCapture = "blocked" | "follows" | "allowed";

export interface RootScreen {
	readonly capture: LockCapture;
	readonly name: string;
	readonly options?:
		| NativeStackNavigationOptions
		| ((context: ScreenContext) => NativeStackNavigationOptions);
}

export const screenOptions = (
	screen: RootScreen,
	context: ScreenContext
): NativeStackNavigationOptions | undefined =>
	typeof screen.options === "function"
		? screen.options(context)
		: screen.options;

export const NO_GESTURE = {
	gestureEnabled: false,
} as const satisfies NativeStackNavigationOptions;

export const PLAYER_OPTIONS = {
	animation: "slide_from_bottom",
	presentation: "fullScreenModal",
} as const satisfies NativeStackNavigationOptions;

const SHEET_RADIUS = 40;

export const fitSheet = ({
	surface,
}: ScreenContext): NativeStackNavigationOptions => ({
	contentStyle: { backgroundColor: surface },
	presentation: "formSheet",
	sheetAllowedDetents: "fitToContents",
	sheetCornerRadius: SHEET_RADIUS,
	sheetGrabberVisible: true,
});

/**
 * `fitSheet` for a sheet outside `(protected)`, where the screen context isn't
 * built: the root's update notice, first run's "Have a gift code?" (#1027).
 */
export const outsideSheet = (
	surface: string
): NativeStackNavigationOptions => ({
	...fitSheet({
		background: "",
		liquidGlass: false,
		reducedMotion: false,
		surface,
	}),
	animation: "default",
});

export const DETACHED_SHEET = {
	animation: "none",
	contentStyle: { backgroundColor: "transparent" },
	presentation: "transparentModal",
} as const satisfies NativeStackNavigationOptions;
