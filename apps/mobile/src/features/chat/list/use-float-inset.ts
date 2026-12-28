import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMiniPlayerInset } from "@/lib/now-playing/now-playing-store";

/** On Android the screen ends at the tab bar. On iOS it goes behind it, and the inset covers it. */
const ENDS_AT_TABS = process.env.EXPO_OS === "android";

/** How far up something floats over the chats, to clear the tab bar and the mini player. */
export function useFloatInset(aboveTabs: boolean): number {
	const insets = useSafeAreaInsets();
	const player = useMiniPlayerInset();
	return (aboveTabs && ENDS_AT_TABS ? 0 : insets.bottom) + player;
}
