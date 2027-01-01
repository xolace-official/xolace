import { View } from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { shortFade } from "@/design/entering";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { cn } from "@/lib/cn";
import { playSoftPress } from "@/lib/haptics";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useTokenColor } from "@/lib/use-token-color";

const TICK = { android: "check", ios: "checkmark" } as const;
const TICK_SIZE = 12;
const TICK_IN_MS = 180;

interface Props {
	/** Flux's guess, which the person hasn't said yes to. */
	guessed: boolean;
	height: number;
	label: string;
	/** One of several that can be on at once, rather than the card's one answer. */
	many: boolean;
	on: boolean;
	onPress: () => void;
}

export function AnswerPill({
	guessed,
	height,
	label,
	many,
	on,
	onPress,
}: Props) {
	return (
		<PressScale
			accessibilityHint={guessed ? "Flux's guess" : undefined}
			accessibilityLabel={label}
			accessibilityRole={many ? "checkbox" : "radio"}
			accessibilityState={{ checked: on }}
			card
			className={cn(
				"flex-row items-center justify-between rounded-[29px] border-[2.5px] border-continuous py-1.5 pl-[18px]",
				many ? "pr-3" : "pr-[14px]",
				on
					? "border-intake-ink bg-intake-pill-on"
					: "border-intake-pill-edge bg-intake-pill",
				guessed && "border-intake-ink border-dashed"
			)}
			haptic={playSoftPress}
			onPress={onPress}
			style={{ minHeight: height }}
		>
			<AppText
				className={cn("shrink text-intake-ink", many && "text-[16px]")}
				variant="body"
				weight="medium"
			>
				{label}
			</AppText>
			{many ? null : <Ring on={on} />}
			{many && on ? <Tick className="absolute -top-2 -right-1" /> : null}
		</PressScale>
	);
}

function Ring({ on }: { on: boolean }) {
	return (
		<View className="size-6 items-center justify-center">
			{on ? (
				<Tick />
			) : (
				<View className="absolute inset-0 rounded-full border-2 border-intake-line" />
			)}
		</View>
	);
}

function Tick({ className }: { className?: string }) {
	const reduced = useEffectiveReducedMotion();
	const onInk = useTokenColor("intake-on-ink");
	return (
		<Animated.View
			className={cn(
				"size-6 items-center justify-center rounded-full bg-intake-ink",
				className
			)}
			entering={
				reduced
					? shortFade()
					: ZoomIn.duration(TICK_IN_MS).reduceMotion(
							PLAY_AS_CHOSEN.reduceMotion
						)
			}
		>
			<Icon color={onInk} name={TICK} size={TICK_SIZE} weight="bold" />
		</Animated.View>
	);
}
