import { Image } from "expo-image";
import { useState } from "react";
import Animated, {
	useAnimatedStyle,
	useFrameCallback,
	useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { looseDrift, STILL_BOX } from "@/lib/loose-dots/loose-drift";
import { useOSReducedMotion } from "@/lib/motion/os-reduced-motion";
import { LAUNCH_COPY } from "../copy";
import { COVER_CLASS, type LaunchScheme } from "../launch-model";
import { useLaunch } from "../launch-store";
import { CoverCanvas } from "./cover-canvas";
import { coverOver, OWN_GROUND_S, TO_SKY } from "./cover-times";

const STILL: Record<LaunchScheme, number> = {
	dark: require("@/assets/images/launch/dots-dark.png"),
	light: require("@/assets/images/launch/dots-light.png"),
};
const STILL_SIZE = { height: STILL_BOX, width: STILL_BOX };
const MAX_FRAME_MS = 50;
/** The canvas has the dots by now, and they have moved less than a pixel. */
const STILL_GOES_S = 0.12;

const reveal = () => useLaunch.getState().reveal();
const done = () => useLaunch.getState().done();

/**
 * The native splash again on the first JS frame, then the same dots adrift until the app
 * is ready. What they do then is the store's `ending`: land as Today's sun, hand over to
 * the first run's dots, or fade. Under Reduce Motion the still picture stays still.
 */
export function Cover({ onShown }: { onShown: () => void }) {
	const reduced = useOSReducedMotion();
	const phase = useLaunch((s) => s.phase);
	const scheme = useLaunch((s) => s.scheme);
	const ending = useLaunch((s) => s.ending);
	const leaving = phase !== "cover";
	const covering = phase === "cover" || phase === "landing";
	// The canvas comes after the still: making one can't hold up the first frame.
	const [shown, setShown] = useState(false);
	const left = useSharedValue(0);
	const over = coverOver(ending, reduced);

	useFrameCallback(({ timeSincePreviousFrame }) => {
		const s = Math.min(MAX_FRAME_MS, timeSincePreviousFrame ?? 0) / 1000;
		if (shown && !reduced) {
			looseDrift.set(looseDrift.get() + s);
		}
		if (!leaving) {
			return;
		}
		const was = left.get();
		const now = was + s;
		left.set(now);
		if (was < TO_SKY.open.from && now >= TO_SKY.open.from) {
			scheduleOnRN(reveal);
		}
		if (was < over && now >= over) {
			scheduleOnRN(done);
		}
	});

	const fade = useAnimatedStyle(() => {
		const q = ending ? 0 : Math.min(1, left.get() / over);
		return { opacity: 1 - q * (2 - q) };
	});
	const ground = useAnimatedStyle(() => ({
		opacity: ending && left.get() > OWN_GROUND_S ? 0 : 1,
	}));
	const still = useAnimatedStyle(() => ({
		opacity: looseDrift.get() > STILL_GOES_S ? 0 : 1,
	}));

	return (
		<Animated.View
			accessibilityElementsHidden={!covering}
			accessibilityLabel={LAUNCH_COPY.cover}
			accessibilityViewIsModal={covering}
			accessible={covering}
			className="absolute inset-0 z-100"
			importantForAccessibility={covering ? "yes" : "no-hide-descendants"}
			pointerEvents={covering ? "auto" : "none"}
			style={fade}
			testID="launch-cover"
		>
			{/* The still has the ground painted in, so the two go together. */}
			<Animated.View
				className={`absolute inset-0 items-center justify-center ${COVER_CLASS[scheme]}`}
				style={ground}
			>
				<Animated.View style={still}>
					<Image
						contentFit="contain"
						onDisplay={() => {
							onShown();
							setShown(true);
						}}
						priority="high"
						source={STILL[scheme]}
						style={STILL_SIZE}
						transition={0}
					/>
				</Animated.View>
			</Animated.View>
			{(shown || leaving) && !reduced ? (
				<CoverCanvas ending={ending} left={left} scheme={scheme} />
			) : null}
		</Animated.View>
	);
}
