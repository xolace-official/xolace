import { useIsFocused } from "expo-router/react-navigation";
import { CareSheet } from "@/components/shared/care-sheet";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { MAKE_KIT } from "./copy";
import { useMakeKitScreen } from "./make-data";

/**
 * Over the maker when their "for when…" line reads as a crisis: nothing saved,
 * the words kept. The overview stays under a step, so only the one in front opens.
 */
export function MakeCare() {
	const { actions, care } = useMakeKitScreen();
	const inFront = useIsFocused();
	return (
		<CareSheet
			copy={MAKE_KIT.care}
			from="kit_words"
			onClose={actions.closeCare}
			onLeave={actions.closeCare}
			open={care && inFront}
			reduced={useEffectiveReducedMotion()}
		/>
	);
}
