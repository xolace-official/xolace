// PROTOTYPE (throwaway, #1271). What every header bar shares.
import { router } from "expo-router";

export const BACK = { android: "arrow_back", ios: "chevron.left" } as const;
export const HELP = { android: "support", ios: "lifepreserver" } as const;
export const MORE = { android: "more_horiz", ios: "ellipsis" } as const;
export const noop = () => undefined;

export function back() {
	if (router.canGoBack()) {
		router.back();
	}
}

/** What A and B draw: the status line, or null for A's plain name pill. */
export interface BarProps {
	plain: boolean;
	quiet: boolean;
	sub: string;
}
