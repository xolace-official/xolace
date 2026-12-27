import { useWindowDimensions, View } from "react-native";
import Animated, {
	interpolate,
	type SharedValue,
	useAnimatedReaction,
	useAnimatedStyle,
	useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { spring } from "@/design/springs";
import { cn } from "@/lib/cn";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useTokenColor } from "@/lib/use-token-color";
import { ACT_ICON, canDo, type IconAct } from "../acts/acts";

export type Side = "leading" | "trailing";

/** The width a button takes. */
export const SLOT = 56;
const PADDING = 8;
/** How far a full pull goes: this much of the width, or this far past the buttons. */
const PULL = { past: 24, share: 0.55 };
const SWELL = 0.18;

const FILL: Record<IconAct, string> = {
	always: "bg-muted",
	archive: "bg-ember",
	read: "bg-accent",
	unarchive: "bg-ember",
	unmark: "bg-accent",
	unmute: "bg-muted",
	unread: "bg-accent",
};

interface Props {
	acts: IconAct[];
	connected: boolean;
	/** Letting go now does the outermost, or no longer does. */
	onArm: (armed: boolean) => void;
	onPress: (act: IconAct) => void;
	progress: SharedValue<number>;
	/** A long pull does the outermost. */
	pulls: boolean;
	/** The row is off its place. Until then only the room for the buttons is there. */
	shown: boolean;
	side: Side;
	translation: SharedValue<number>;
}

/**
 * The round buttons a row slides off. They grow as it goes. Past the arm point the outermost
 * swells and stays at the row's edge, and the others fade. A screen reader has them as the row's
 * own actions.
 */
export function Rail(props: Props) {
	const { onArm, pulls, side, translation } = props;
	const width = props.acts.length * SLOT + PADDING;
	const screen = useWindowDimensions().width;
	const reduced = useEffectiveReducedMotion();
	const armAt = Math.max(screen * PULL.share, width + PULL.past);
	const armed = useSharedValue(0);
	const out = side === "trailing" ? -1 : 1;
	// Here and not with the buttons: on a slow phone those can come after a quick pull is over.
	useAnimatedReaction(
		() => pulls && translation.get() * out > armAt,
		(now, before) => {
			if (now !== (before ?? false)) {
				armed.set(spring("pop", now ? 1 : 0, reduced));
				scheduleOnRN(onArm, now);
			}
		}
	);
	return (
		<View
			accessibilityElementsHidden
			className="flex-row items-center px-1"
			importantForAccessibility="no-hide-descendants"
			style={{ width }}
		>
			{props.shown ? (
				<Buttons {...props} armed={armed} out={out} width={width} />
			) : null}
		</View>
	);
}

function Buttons({
	acts,
	armed,
	connected,
	onPress,
	out,
	progress,
	side,
	translation,
	width,
}: Props & { armed: SharedValue<number>; out: 1 | -1; width: number }) {
	const grow = useAnimatedStyle(() => {
		const p = progress.get();
		return {
			opacity: interpolate(p, [0.15, 0.7], [0, 1], "clamp"),
			transform: [{ scale: interpolate(p, [0, 1], [0.4, 1], "clamp") }],
		};
	});
	const others = useAnimatedStyle(() => ({ opacity: 1 - 0.7 * armed.get() }));
	const outermost = useAnimatedStyle(() => {
		const past = Math.max(0, translation.get() * out - width);
		return {
			transform: [
				{ translateX: out * past * armed.get() },
				{ scale: 1 + SWELL * armed.get() },
			],
		};
	});
	const outer = side === "trailing" ? acts.length - 1 : 0;
	return acts.map((act, i) => (
		<Animated.View
			key={act}
			style={[{ width: SLOT, zIndex: i === outer ? 1 : 0 }, grow]}
		>
			<Animated.View style={i === outer ? outermost : others}>
				<RoundButton
					act={act}
					off={!canDo(act, connected)}
					onPress={() => onPress(act)}
				/>
			</Animated.View>
		</Animated.View>
	));
}

/** `off`: greyed. A tap on it says why. */
function RoundButton({
	act,
	off,
	onPress,
}: {
	act: IconAct;
	off: boolean;
	onPress: () => void;
}) {
	const ink = useTokenColor("accent-foreground");
	return (
		<PressScale className="items-center" onPress={onPress}>
			<View
				className={cn(
					"size-11 items-center justify-center rounded-full",
					off ? "bg-muted opacity-40" : FILL[act]
				)}
			>
				<Icon color={ink} name={ACT_ICON[act]} size={18} />
			</View>
		</PressScale>
	);
}
