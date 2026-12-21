// PROTOTYPE (throwaway, #1271). The long-press menu in three shapes.
// iMessage: the thread blurs, the bubble lifts in place, tapbacks above, a menu below;
//   if the menu won't fit, everything slides up together.
// Signal: the thread dims, the bubble stays put, reactions above, actions in a bar at
//   the bottom.
// Calm: nothing lifts; a sheet rises from the bottom with the reactions and actions.
import { useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import Animated, {
	FadeIn,
	FadeOut,
	SlideInDown,
	SlideOutDown,
	ZoomIn,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { BlurView } from "@/components/shared/styled";
import { useScheme } from "@/design/scheme";
import { cn } from "@/lib/cn";
import { type Frame, REACTIONS, useProto } from "../proto-context";
import type { MessageRow, ProtoMessage } from "../proto-model";
import { chromeOf, isD } from "../use-proto-thread";
import { VARIANTS } from "../variants/variants";
import { EmojiSheet } from "./droid-menu";
import { MenuRow, ReactionStrip, useMenu } from "./menu-actions";
import { kitFor } from "./menu-kit";
import { useSlidePick } from "./use-slide-pick";

const ROW_H = 46;
const STRIP_H = 52;
const GAP = 10;
const GRID_H = 230;

function cloneRow(m: ProtoMessage): MessageRow {
	return {
		big: false,
		first: true,
		id: m.id,
		kind: "message",
		last: true,
		message: m,
		showStatus: false,
	};
}

export function MessageMenu({
	target,
	onClose,
}: {
	target: { message: ProtoMessage; frame: Frame };
	onClose: () => void;
}) {
	const { variant } = useProto();
	const { height, width } = useWindowDimensions();
	const insets = useSafeAreaInsets();
	const scheme = useScheme();
	const { menu, offline, react, run } = useMenu(target.message, onClose);
	const { message: m, frame } = target;
	const kit = VARIANTS.find((v) => v.key === variant) ?? VARIANTS[0];
	const reactOff = offline || !menu.reactions;
	// D and its no-glass takes (#1284) draw a strip and a panel; "+" swaps the panel for
	// emoji. Each take brings its own pieces (menu-kit.ts).
	const glass = isD(variant);
	const pieces = kitFor(variant);
	const [picking, setPicking] = useState(false);
	const divider = menu.items.findIndex(
		(it, i) => it.danger && i > 0 && !menu.items[i - 1].danger
	);
	const slide = useSlidePick({
		divider,
		enabled: glass,
		onPanel: (i) => run(menu.items[i]),
		onStrip: (i) => {
			if (i === REACTIONS.length) {
				setPicking(true);
			} else if (!reactOff) {
				react(REACTIONS[i]);
			}
		},
		rows: picking || !pieces.Actions ? 0 : menu.items.length,
		taps: menu.reactions ? REACTIONS.length : 0,
	});

	if (variant === "calm") {
		return (
			<View className="absolute inset-0 z-20">
				<Animated.View
					className="absolute inset-0 bg-foreground/25"
					entering={FadeIn}
					exiting={FadeOut}
				>
					<Pressable className="flex-1" onPress={onClose} />
				</Animated.View>
				<Animated.View
					className="absolute right-0 bottom-0 left-0 rounded-t-[28px] bg-surface pt-3"
					entering={SlideInDown.springify().dampingRatio(0.9)}
					exiting={SlideOutDown.duration(200)}
					style={{ paddingBottom: insets.bottom + 8 }}
				>
					<View className="mb-2 h-1 w-9 self-center rounded-full bg-separator" />
					<AppText
						className="mx-5 mb-3"
						color="muted"
						numberOfLines={2}
						variant="callout"
					>
						“{m.text}”
					</AppText>
					{menu.reactions ? (
						<View className="mx-4 mb-2">
							<ReactionStrip disabled={reactOff} m={m} onReact={react} />
						</View>
					) : null}
					{menu.items.map((it, i) => (
						<MenuRow
							item={it}
							key={it.action}
							last={i === menu.items.length - 1}
							offline={offline}
							onPress={() => run(it)}
						/>
					))}
				</Animated.View>
			</View>
		);
	}

	const imessage = chromeOf(variant) === "imessage";
	let menuH = imessage ? menu.items.length * ROW_H : 0;
	if (glass) {
		if (picking) {
			menuH = pieces.sheet ? 0 : GRID_H;
		} else {
			menuH = pieces.Actions ? menuH + 24 : 0;
		}
	}
	const floor = height - insets.bottom - (imessage ? 24 : 96);
	const lift = Math.max(0, frame.y + frame.height + GAP + menuH - floor);
	const top = Math.max(insets.top + STRIP_H + GAP + 50, frame.y - lift);
	const side = m.mine
		? { right: Math.max(12, width - frame.x - frame.width) }
		: { left: Math.max(12, frame.x) };
	let glassPanel: React.ReactNode = null;
	if (picking && pieces.Grid) {
		glassPanel = <pieces.Grid onPick={react} />;
	} else if (!picking && pieces.Actions) {
		glassPanel = (
			<pieces.Actions
				hover={slide.hover?.zone === "panel" ? slide.hover.i : undefined}
				items={menu.items}
				offline={offline}
				onRun={run}
			/>
		);
	}
	// D3 and D2 on Android pick from a sheet instead (Signal's, Google Messages').
	if (picking && pieces.sheet) {
		return <EmojiSheet onClose={onClose} onPick={react} />;
	}
	const backdrop = glass ? pieces.backdrop : imessage ? "blur" : "dim";

	return (
		<View className="absolute inset-0 z-20">
			<Animated.View
				className="absolute inset-0"
				entering={FadeIn.duration(180)}
				exiting={FadeOut.duration(160)}
			>
				{backdrop === "blur" ? (
					<BlurView
						className="absolute inset-0"
						intensity={40}
						tint={scheme === "dark" ? "dark" : "light"}
					/>
				) : null}
				{backdrop === "dim" ? (
					<View className="absolute inset-0 bg-background/80" />
				) : null}
				{backdrop === "scrim" ? (
					<View className="absolute inset-0 bg-black/45" />
				) : null}
				<Pressable className="flex-1" onPress={onClose} />
			</Animated.View>
			{menu.reactions ? (
				<Animated.View
					className={cn(
						"absolute",
						!glass && "rounded-full bg-surface px-1.5 py-1 shadow-card",
						!glass && reactOff && "opacity-60"
					)}
					entering={ZoomIn.springify().dampingRatio(0.7)}
					onLayout={slide.onStripLayout}
					style={{ top: top - STRIP_H - GAP - (glass ? 6 : 0), ...side }}
				>
					{glass ? (
						<pieces.Strip
							disabled={reactOff}
							hover={slide.hover?.zone === "strip" ? slide.hover.i : undefined}
							m={m}
							onMore={() => setPicking(true)}
							onReact={react}
						/>
					) : (
						<ReactionStrip disabled={reactOff} m={m} onReact={react} />
					)}
				</Animated.View>
			) : null}
			<Animated.View
				entering={
					imessage
						? ZoomIn.springify()
								.dampingRatio(0.7)
								.withInitialValues({ transform: [{ scale: 0.98 }] })
						: undefined
				}
				pointerEvents="none"
				style={{ position: "absolute", top, width: frame.width, ...side }}
			>
				<kit.Bubble row={cloneRow(m)} />
				{pieces.contextBar ? (
					<View className="absolute inset-0 rounded-[20px] bg-accent/20" />
				) : null}
			</Animated.View>
			{pieces.contextBar ? (
				<pieces.ContextBar
					items={menu.items}
					offline={offline}
					onClose={onClose}
					onRun={run}
					top={insets.top}
				/>
			) : null}
			{imessage ? (
				<Animated.View
					className={cn(
						"absolute",
						!glass &&
							"w-[240px] overflow-hidden rounded-[16px] bg-surface shadow-card"
					)}
					entering={ZoomIn.springify().dampingRatio(0.85)}
					key={picking ? "emoji" : "actions"}
					onLayout={slide.onPanelLayout}
					style={{ top: top + frame.height + GAP, ...side }}
				>
					{glass ? glassPanel : null}
					{!glass &&
						menu.items.map((it, i) => (
							<MenuRow
								item={it}
								key={it.action}
								last={i === menu.items.length - 1}
								offline={offline}
								onPress={() => run(it)}
							/>
						))}
				</Animated.View>
			) : (
				<Animated.View
					className="absolute right-0 bottom-0 left-0 flex-row justify-around border-separator border-t bg-surface pt-2"
					entering={SlideInDown.duration(180)}
					style={{ paddingBottom: insets.bottom + 6 }}
				>
					{menu.items.map((it) => (
						<Pressable
							className={cn(
								"items-center px-2 py-2",
								it.needsConnection && offline && "opacity-40"
							)}
							key={it.action}
							onPress={() => run(it)}
						>
							<AppText
								className="text-[13px]"
								color={it.danger ? "dangerInk" : "foreground"}
								variant="caption"
								weight="semibold"
							>
								{it.label}
							</AppText>
							{it.needsConnection && offline ? (
								<AppText
									className="text-[10px]"
									color="muted"
									variant="caption"
								>
									Needs a connection
								</AppText>
							) : null}
						</Pressable>
					))}
				</Animated.View>
			)}
		</View>
	);
}
