import Animated from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import type { MenuLayout } from "./menu-layout";
import { comes } from "./surface";

const COMES = comes(1);

/** Over the menu, while some of it is greyed: why. */
export function Note({
	layout: { note },
	why,
}: {
	layout: MenuLayout;
	why?: string;
}) {
	const reduced = useEffectiveReducedMotion();
	if (!(note && why)) {
		return null;
	}
	const { height, width, x, y } = note;
	return (
		<Animated.View
			className="absolute"
			pointerEvents="none"
			style={{ height, left: x, top: y, width }}
			{...COMES(reduced)}
		>
			<AppText center color="muted" variant="caption" weight="semibold">
				{why}
			</AppText>
		</Animated.View>
	);
}
