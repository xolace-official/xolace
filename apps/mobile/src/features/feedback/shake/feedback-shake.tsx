import { usePathname } from "expo-router";
import { useNavigationHeld } from "@/lib/navigation-gate";
import {
	useDevMenuTrigger,
	useFeedbackShake,
	useShakeHint,
} from "./use-feedback-shake";

const REFLECT_ROUTE = "/reflect";

export function FeedbackShake() {
	const pathname = usePathname();
	const here = pathname !== REFLECT_ROUTE;
	// Off while the app lock covers the app: a shake there would open the tray above it.
	const held = useNavigationHeld();
	useDevMenuTrigger();
	useShakeHint(here);
	useFeedbackShake({ enabled: here && !held });
	return null;
}
