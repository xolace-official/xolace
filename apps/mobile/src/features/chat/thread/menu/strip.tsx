import type { ReactNode } from "react";
import { Pressable, View, type ViewInstance } from "react-native";
import Animated, {
	type SharedValue,
	useAnimatedStyle,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { spring } from "@/design/springs";
import { cn } from "@/lib/cn";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useScreenReaderFocus } from "@/lib/use-screen-reader-focus";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../../copy";
import {
	type MenuLayout,
	NOTE_HEIGHT,
	SIX,
	SMILEY_GAP,
	type Spot,
	STRIP_HEIGHT,
	STRIP_PAD,
} from "./menu-layout";
import { comes, Surface } from "./surface";

const SMILEY = { android: "add_reaction", ios: "face.smiling" } as const;
const EMOJI_SWELLS = 1.45;
const SMILEY_SWELLS = 1.2;
const COMES = comes(0.7);

/** Over the message: six reactions, and a smiley for all the others. */
export function Strip({
	hover,
	layout: { cell, strip },
	mine,
	onMore,
	onPick,
	six,
	why,
}: {
	hover: SharedValue<Spot | null>;
	layout: MenuLayout;
	/** The reaction of yours that is on it. */
	mine?: string;
	onMore: () => void;
	onPick: (emoji: string) => void;
	six: string[];
	/** Why none of it can be done now. */
	why?: string;
}) {
	const reduced = useEffectiveReducedMotion();
	const color = useTokenColor("foreground");
	const first = useScreenReaderFocus<ViewInstance>(true);
	if (!strip) {
		return null;
	}
	const off = why !== undefined;
	const { height, width, x, y } = strip;
	return (
		<Animated.View
			className="absolute flex-row"
			style={{ gap: SMILEY_GAP, height, left: x, top: y, width }}
			{...COMES(reduced)}
		>
			{why ? (
				<View
					className="absolute right-0 left-0"
					style={{ height: NOTE_HEIGHT, top: -NOTE_HEIGHT }}
				>
					<AppText center color="muted" variant="caption" weight="semibold">
						{why}
					</AppText>
				</View>
			) : null}
			<View
				className="flex-1 flex-row items-center"
				style={{ paddingHorizontal: STRIP_PAD }}
			>
				<Surface radius={height / 2} />
				{six.map((emoji, index) => (
					<Pressable
						accessibilityHint={why}
						accessibilityLabel={
							emoji === mine
								? COPY.menu.takeOff(emoji)
								: COPY.menu.reactWith(emoji)
						}
						accessibilityRole="button"
						accessibilityState={{ disabled: off, selected: emoji === mine }}
						className={cn(
							"aspect-square items-center justify-center rounded-full",
							emoji === mine && "bg-accent/25",
							off && "opacity-45"
						)}
						disabled={off}
						key={emoji}
						onPress={() => onPick(emoji)}
						ref={index === 0 ? first : undefined}
						style={{ width: cell }}
						testID={`react-${index}`}
					>
						<Swell
							hover={hover}
							index={index}
							reduced={reduced}
							to={EMOJI_SWELLS}
						>
							<AppText
								allowFontScaling={false}
								className="text-[27px] leading-[34px]"
								variant="body"
							>
								{emoji}
							</AppText>
						</Swell>
					</Pressable>
				))}
			</View>
			<Swell
				hover={hover}
				index={SIX.length}
				reduced={reduced}
				to={SMILEY_SWELLS}
			>
				<Pressable
					accessibilityHint={why}
					accessibilityLabel={COPY.menu.more}
					accessibilityRole="button"
					accessibilityState={{ disabled: off }}
					className={cn("items-center justify-center", off && "opacity-45")}
					disabled={off}
					onPress={onMore}
					style={{ height: STRIP_HEIGHT, width: STRIP_HEIGHT }}
					testID="react-more"
				>
					<Surface radius={STRIP_HEIGHT / 2} />
					<Icon color={color} name={SMILEY} size={22} />
				</Pressable>
			</Swell>
		</Animated.View>
	);
}

/** Grows while the finger is on it. With less motion it is lit instead. */
function Swell({
	children,
	hover,
	index,
	reduced,
	to,
}: {
	children: ReactNode;
	hover: SharedValue<Spot | null>;
	index: number;
	reduced: boolean;
	to: number;
}) {
	const swell = useAnimatedStyle(() => {
		const spot = hover.get();
		const on = spot?.zone === "strip" && spot.index === index;
		return {
			transform: [{ scale: spring("pop", on && !reduced ? to : 1, reduced) }],
		};
	});
	const light = useAnimatedStyle(() => {
		const spot = hover.get();
		const on = spot?.zone === "strip" && spot.index === index;
		return { opacity: on && reduced ? 1 : 0 };
	});
	return (
		<Animated.View style={swell}>
			<Animated.View
				className="absolute inset-0 rounded-full bg-foreground/15"
				style={light}
			/>
			{children}
		</Animated.View>
	);
}
