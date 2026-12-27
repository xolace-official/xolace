import { useEffect, useState } from "react";
import { Platform, Pressable, useWindowDimensions, View } from "react-native";
import { KeyboardController } from "react-native-keyboard-controller";
import Animated, {
	FadeIn,
	FadeOut,
	useAnimatedReaction,
	useAnimatedStyle,
	useSharedValue,
} from "react-native-reanimated";
import {
	useSafeAreaFrame,
	useSafeAreaInsets,
} from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { BlurView } from "@/components/shared/styled";
import { useScheme } from "@/design/scheme";
import { PLAY_AS_CHOSEN, spring } from "@/design/springs";
import { BODY_MAX_SCALE } from "@/design/type";
import { cn } from "@/lib/cn";
import { tap } from "@/lib/haptics";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { COPY } from "../../copy";
import { useThreadScreen } from "../thread-data";
import { Bubble } from "../timeline/bubble";
import type { MessageRow } from "../timeline/rows";
import {
	aroundBubble,
	BUBBLE_TOP,
	menuLayout,
	type Spot,
	sixWith,
} from "./menu-layout";
import { Note } from "./note";
import { type Action, apartFrom, needsServer } from "./offers";
import { Panel } from "./panel";
import { Strip } from "./strip";
import { useClosing } from "./use-closing";
import type { OpenMenu, Pointer } from "./use-message-menu";

/** Android gets a wash of colour here, not a blur, so it takes more to set the message apart. */
const BLUR = Platform.OS === "android" ? 85 : 40;
const { reduceMotion } = PLAY_AS_CHOSEN;
const BLURS = FadeIn.duration(180).reduceMotion(reduceMotion);
const CLEARS = FadeOut.duration(160).reduceMotion(reduceMotion);
/** A row of the panel: its text, which grows with the phone's text size, and the space around it. */
const LINE = 24;
const AROUND_LINE = 22;
/** The longest label, likewise, with its icon beside it. */
const LABEL = 174;
const BESIDE_LABEL = 76;

/** What a hold on a message opens: the thread blurs, and the message stays, with this around it. */
export function MessageMenu({
	menu: { frame, offers, row },
	onAct,
	onClose,
	pointer: { hover, layout: shown, picked, top },
}: {
	menu: OpenMenu;
	onAct: (action: Action, row: MessageRow) => void;
	onClose: () => void;
	pointer: Pointer;
}) {
	const {
		actions: { react },
		state: { needs: why },
	} = useThreadScreen();
	const reduced = useEffectiveReducedMotion();
	const scheme = useScheme();
	const insets = useSafeAreaInsets();
	const screen = useSafeAreaFrame();
	const { fontScale } = useWindowDimensions();
	const textScale = Math.min(fontScale, BODY_MAX_SCALE);
	const [asksForAll, setAsksForAll] = useState(false);
	// Without a connection the grid makes way for what still works.
	const picking = asksForAll && why === undefined;
	// The keyboard stays up under it, so there is nothing to bring back afterwards.
	const [keyboard] = useState(() =>
		KeyboardController.isVisible() ? KeyboardController.state().height : 0
	);
	useClosing(onClose);
	const layout = menuLayout({
		actions: offers.actions.length,
		apart: apartFrom(offers.actions),
		bottom: Math.max(insets.bottom, keyboard),
		frame,
		mine: row.mine,
		note:
			why !== undefined && (offers.reacts || offers.actions.some(needsServer)),
		panelTakes: LABEL * textScale + BESIDE_LABEL,
		picking,
		reacts: offers.reacts,
		rowHeight: LINE * textScale + AROUND_LINE,
		screen,
		top: insets.top,
	});
	const { bubble } = layout;
	const parts = aroundBubble(layout);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the held finger, on the UI thread, what is where around the message.
	useEffect(() => {
		shown.set(parts);
	}, [parts, shown]);
	// biome-ignore lint/plugin/no-unreasoned-effect: the finger has no menu to slide over once this has gone.
	useEffect(() => () => shown.set(null), [shown]);

	const mine = row.reactions?.find((one) => one.mine)?.emoji;
	const six = sixWith(mine);
	const pick = (emoji: string) => {
		onClose();
		tap();
		if (row.itemId) {
			react(row.itemId, emoji === mine ? null : emoji);
		}
	};
	const act = (action: Action) => {
		onClose();
		onAct(action, row);
	};
	const more = () => setAsksForAll((was) => !was);
	const letGo = ({ index, zone }: Spot) => {
		if (zone === "panel") {
			const action = offers.actions[index];
			if (action && !(why && needsServer(action))) {
				act(action);
			}
			return;
		}
		const emoji = six[index];
		if (emoji) {
			pick(emoji);
		} else {
			more();
		}
	};
	useAnimatedReaction(
		() => picked.get(),
		(spot, before) => {
			if (spot && spot !== before) {
				// Or the next menu, opened without a finger, would take it for its own.
				picked.set(null);
				scheduleOnRN(letGo, spot);
			}
		}
	);

	const cut = bubble.height < frame.height;
	const y = useSharedValue(cut ? bubble.y : frame.y);
	// biome-ignore lint/plugin/no-unreasoned-effect: moves the message to where there is room for the menu (a Reanimated shared value).
	useEffect(() => {
		y.set(reduced ? bubble.y : spring("settle", bubble.y, reduced));
	}, [bubble.y, reduced, y]);
	useAnimatedReaction(
		() => y.get(),
		(now) => top.set(now)
	);
	const slides = useAnimatedStyle(() => ({
		transform: [{ translateY: y.get() - BUBBLE_TOP }],
	}));
	return (
		<View
			accessibilityViewIsModal
			className="absolute inset-0 z-20"
			onAccessibilityEscape={onClose}
			testID="message-menu"
		>
			<Animated.View
				className="absolute inset-0"
				entering={BLURS}
				exiting={CLEARS}
			>
				<BlurView
					className="absolute inset-0"
					intensity={BLUR}
					tint={scheme === "dark" ? "dark" : "light"}
				/>
				<Pressable
					accessibilityLabel={COPY.menu.close}
					accessibilityRole="button"
					className="flex-1"
					onPress={onClose}
					testID="menu-close"
				/>
			</Animated.View>
			<Animated.View
				className="absolute inset-0"
				pointerEvents="box-none"
				style={slides}
			>
				<Animated.View
					accessibilityElementsHidden
					className={cn("absolute", cut && "overflow-hidden rounded-[19px]")}
					exiting={CLEARS}
					importantForAccessibility="no-hide-descendants"
					pointerEvents="none"
					style={{
						height: bubble.height,
						left: bubble.x,
						top: BUBBLE_TOP,
						width: bubble.width,
					}}
				>
					{/* As tall as it is, or a cut one would lay out its text again to fit. */}
					<View style={{ height: frame.height }}>
						<Bubble row={row} />
					</View>
				</Animated.View>
				<Note layout={parts} why={why} />
				<Strip
					hover={hover}
					layout={parts}
					mine={mine}
					onMore={more}
					onPick={pick}
					six={six}
					why={why}
				/>
				<Panel
					actions={offers.actions}
					hover={hover}
					layout={parts}
					onAct={act}
					onPick={pick}
					picking={picking}
					reacts={offers.reacts}
					why={why}
				/>
			</Animated.View>
		</View>
	);
}
