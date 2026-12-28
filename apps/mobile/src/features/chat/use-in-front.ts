import { useIsFocused } from "expo-router/react-navigation";
import { useAppActive } from "@/components/shared/use-app-active";
import { useNavigationHeld } from "@/lib/navigation-gate";

/** Whether this screen is before someone: not with the app away or locked, nor under another. */
export function useInFront(): boolean {
	const focused = useIsFocused();
	const foreground = useAppActive();
	const locked = useNavigationHeld();
	return focused && foreground && !locked;
}
