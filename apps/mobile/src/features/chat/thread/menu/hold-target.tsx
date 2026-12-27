import type { ReactNode } from "react";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import { playTextureSelect } from "@/lib/haptics";
import { sameSpot, spotOnMoving } from "./menu-layout";
import type { Pointer } from "./use-message-menu";

const HOLD_MS = 260;
/** Until it has moved this far, the finger is only holding, whatever came up under it. */
const SLIDES = 10;

/**
 * Hold a message to open its menu, then slide to something in it and let go to pick that. A finger
 * that moves before the hold is a scroll or a swipe. `children` is one view.
 */
export function HoldTarget({
	children,
	enabled,
	onHold,
	pointer: { hover, layout, picked, top },
}: {
	children: ReactNode;
	enabled: boolean;
	onHold: () => void;
	pointer: Pointer;
}) {
	const hold = usePanGesture({
		activateAfterLongPress: HOLD_MS,
		enabled,
		onActivate: () => {
			hover.set(null);
			picked.set(null);
			scheduleOnRN(onHold);
		},
		onDeactivate: (e) => {
			// The menu can have gone under the finger, or still be moving under one that stopped.
			const menu = layout.get();
			picked.set(
				e.canceled || !menu || !hover.get()
					? null
					: spotOnMoving(menu, top.get(), e.absoluteX, e.absoluteY)
			);
			hover.set(null);
		},
		onUpdate: (e) => {
			const menu = layout.get();
			const was = hover.get();
			const slides = Math.hypot(e.translationX, e.translationY) > SLIDES;
			if (!(menu && (was || slides))) {
				return;
			}
			const spot = spotOnMoving(menu, top.get(), e.absoluteX, e.absoluteY);
			if (sameSpot(spot, was)) {
				return;
			}
			hover.set(spot);
			if (spot) {
				scheduleOnRN(playTextureSelect);
			}
		},
	});
	return <GestureDetector gesture={hold}>{children}</GestureDetector>;
}
