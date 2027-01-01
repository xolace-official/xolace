import { isLiquidGlassAvailable } from "expo-glass-effect";
import type { ReactNode } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { BackButton } from "@/components/shared/back-button";
import { PressScale } from "@/components/shared/press-scale";
import { spring } from "@/design/springs";
import { INTAKE_COPY } from "@/features/intake/v2/copy";
import { CARDS } from "@/features/intake/v2/heard";
import { playSoftPress } from "@/lib/haptics";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";

const GLASS = isLiquidGlassAvailable();
const TOP_GAP = 5;
/** The cards, then the name. */
const STEPS = CARDS.length + 1;

interface Props {
	/** Steps done counting this one, or null where there is nothing to count yet. */
	at: number | null;
	onBack: (() => void) | null;
	onSkip: (() => void) | null;
	tint?: string;
}

/** Back, how far along, and Skip, in the same place on every step that has them. */
export function IntakeTop({ at, onBack, onSkip, tint }: Props) {
	const insets = useSafeAreaInsets();
	return (
		<View
			className="absolute inset-x-0 top-0 flex-row items-center px-5"
			pointerEvents="box-none"
			style={{ paddingTop: insets.top + TOP_GAP }}
		>
			<Side>
				{onBack ? (
					<BackButton
						// Without real glass the button is a pale disc, which hides a white arrow.
						className={tint && !GLASS ? "bg-intake-photo-glass" : undefined}
						haptic={playSoftPress}
						label={INTAKE_COPY.back}
						onPress={onBack}
						tint={tint}
					/>
				) : null}
			</Side>
			{at === null ? (
				<View className="flex-1" />
			) : (
				<View
					accessibilityLabel={`Question ${at} of ${STEPS}`}
					accessibilityRole="progressbar"
					accessible
					className="flex-1 flex-row gap-1.5 px-5"
				>
					{Array.from({ length: STEPS }, (_, i) => i + 1).map((step) => (
						<Segment key={step} on={step <= at} tint={tint} />
					))}
				</View>
			)}
			<Side end>
				{onSkip ? (
					<PressScale
						className="h-11 justify-center px-1"
						haptic={playSoftPress}
						hitSlop={8}
						onPress={onSkip}
					>
						<AppText color="muted" variant="callout" weight="medium">
							{INTAKE_COPY.skip}
						</AppText>
					</PressScale>
				) : null}
			</Side>
		</View>
	);
}

function Side({ children, end }: { children: ReactNode; end?: boolean }) {
	return (
		<View className={end ? "min-w-11 items-end" : "min-w-11"}>{children}</View>
	);
}

function Segment({ on, tint }: { on: boolean; tint?: string }) {
	const reduced = useEffectiveReducedMotion();
	const fill = useAnimatedStyle(() => ({
		transform: [{ scaleX: spring("glide", on ? 1 : 0, reduced) }],
	}));
	return (
		<View
			className={
				tint
					? "h-1 flex-1 overflow-hidden rounded-full bg-intake-photo-glass"
					: "h-1 flex-1 overflow-hidden rounded-full bg-surface-secondary"
			}
		>
			<Animated.View
				className="absolute inset-0 rounded-full bg-ember"
				style={[{ transformOrigin: "0% 50%" }, fill]}
			/>
		</View>
	);
}
