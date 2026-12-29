import { Fragment } from "react";
import { Pressable, ScrollView, View, type ViewInstance } from "react-native";
import Animated, {
	type SharedValue,
	useAnimatedStyle,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { cn } from "@/lib/cn";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useScreenReaderFocus } from "@/lib/use-screen-reader-focus";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../../copy";
import { EmojiGrid } from "../../emoji/emoji-grid";
import { DIVIDER, type MenuLayout, PANEL_PAD, type Spot } from "./menu-layout";
import { type Action, needsServer } from "./offers";
import { comes, PANEL_RADIUS, Surface } from "./surface";

/** What each action is called and drawn as, here and to a screen reader on the message itself. */
export const ACTIONS: Record<
	Action,
	{ danger?: true; icon: IconName; label: string }
> = {
	copy: {
		icon: { android: "content_copy", ios: "doc.on.doc" },
		label: COPY.menu.copy,
	},
	delete: {
		danger: true,
		icon: { android: "delete", ios: "trash" },
		label: COPY.menu.delete,
	},
	edit: {
		icon: { android: "edit", ios: "pencil" },
		label: COPY.menu.edit,
	},
	reply: {
		icon: { android: "reply", ios: "arrowshape.turn.up.left" },
		label: COPY.quote.reply,
	},
	report: {
		icon: { android: "flag", ios: "flag" },
		label: COPY.menu.report,
	},
};
const COMES = comes(0.85);

/** Under the message: what can be done with it, or the emoji grid in its place. */
export function Panel({
	actions,
	hover,
	layout: { apart, panel, rowHeight },
	onAct,
	onPick,
	picking,
	reacts,
	why,
}: {
	actions: Action[];
	hover: SharedValue<Spot | null>;
	layout: MenuLayout;
	onAct: (action: Action) => void;
	onPick: (emoji: string) => void;
	picking: boolean;
	/** There is a strip, which a screen reader starts at. */
	reacts: boolean;
	/** Why what needs the server can't be done now. */
	why?: string;
}) {
	const reduced = useEffectiveReducedMotion();
	const first = useScreenReaderFocus<ViewInstance>(!reacts);
	const { height, width, x, y } = panel;
	return (
		<Animated.View
			className="absolute"
			key={picking ? "emoji" : "actions"}
			style={{
				height,
				left: x,
				top: y,
				width,
			}}
			{...COMES(reduced)}
		>
			<Surface radius={PANEL_RADIUS} />
			{picking ? (
				<EmojiGrid onPick={onPick} radius={PANEL_RADIUS} width={width} />
			) : (
				// Scrolls only where large text and the keyboard leave no room for every row.
				<ScrollView
					alwaysBounceVertical={false}
					className="rounded-card"
					contentContainerStyle={{ paddingVertical: PANEL_PAD }}
					keyboardShouldPersistTaps="always"
				>
					{actions.map((action, index) => (
						<Fragment key={action}>
							{index === apart ? (
								<View
									className="justify-center px-5"
									style={{ height: DIVIDER }}
								>
									<View className="h-px bg-foreground/10" />
								</View>
							) : null}
							<Row
								action={action}
								height={rowHeight}
								hover={hover}
								index={index}
								onPress={() => onAct(action)}
								ref={index === 0 ? first : undefined}
								why={needsServer(action) ? why : undefined}
							/>
						</Fragment>
					))}
				</ScrollView>
			)}
		</Animated.View>
	);
}

function Row({
	action,
	height,
	hover,
	index,
	onPress,
	ref,
	why,
}: {
	action: Action;
	height: number;
	hover: SharedValue<Spot | null>;
	index: number;
	onPress: () => void;
	ref?: ReturnType<typeof useScreenReaderFocus<ViewInstance>>;
	/** Why it can't be done now. */
	why?: string;
}) {
	const { danger, icon, label } = ACTIONS[action];
	const color = useTokenColor(danger ? "danger-ink" : "foreground");
	const off = why !== undefined;
	const light = useAnimatedStyle(() => {
		const spot = hover.get();
		const on = spot?.zone === "panel" && spot.index === index;
		return { opacity: on && !off ? 1 : 0 };
	});
	return (
		<Pressable
			accessibilityHint={why}
			accessibilityRole="button"
			accessibilityState={{ disabled: off }}
			className={cn(
				"mx-1.5 flex-row items-center gap-3.5 rounded-[18px] px-4 active:bg-foreground/10",
				off && "opacity-45"
			)}
			disabled={off}
			onPress={onPress}
			ref={ref}
			style={{ height }}
			testID={`menu-${action}`}
		>
			<Animated.View
				className="absolute inset-0 rounded-[18px] bg-foreground/10"
				style={light}
			/>
			<Icon color={color} name={icon} size={18} />
			<AppText
				adjustsFontSizeToFit
				className="shrink"
				color={danger ? "dangerInk" : "foreground"}
				numberOfLines={1}
				variant="body"
			>
				{label}
			</AppText>
		</Pressable>
	);
}
