// PROTOTYPE (throwaway, #1284). D2 ("native") on Android: Material 3 in Compose (@expo/ui),
// after Google Messages. Long-press selects the bubble in place, a reaction strip floats
// above it, and the top bar turns into a contextual action bar (close, "1 selected",
// every action as an icon, Report last). No panel under the bubble, so the
// held finger slides only along the strip. "+" opens the emoji sheet (droid-menu.tsx).
// native-menu.ios.tsx is D's SwiftUI menu in system material instead.
import Add from "@expo/material-symbols/add_reaction.xml";
import Close from "@expo/material-symbols/close.xml";
import Copy from "@expo/material-symbols/content_copy.xml";
import Delete from "@expo/material-symbols/delete.xml";
import Edit from "@expo/material-symbols/edit.xml";
import Flag from "@expo/material-symbols/flag.xml";
import Reply from "@expo/material-symbols/reply.xml";
import Undo from "@expo/material-symbols/undo.xml";
import {
	Box,
	Icon,
	IconButton,
	Row,
	Shape,
	Surface,
	Text,
	TopAppBar,
} from "@expo/ui/jetpack-compose";
import {
	animated,
	background,
	clickable,
	clip,
	graphicsLayer,
	padding,
	Shapes,
	size,
	spring,
} from "@expo/ui/jetpack-compose/modifiers";
import type { ImageSourcePropType } from "react-native";
import { View } from "react-native";
import { ThemedHost } from "@/components/shared/themed-host";
import { useTokenColor } from "@/lib/use-token-color";
import { REACTIONS } from "../proto-context";
import type { MenuAction, MenuItem } from "../proto-model";
import type { GlassActions, GlassEmojiGrid } from "./glass-menu-rn";
import { STRIP_PILL_H, type StripProps } from "./glass-menu-shared";
import { NATIVE_BAR_H } from "./native-header";

const ICON: Record<MenuAction, ImageSourcePropType> = {
	copy: Copy,
	delete: Delete,
	edit: Edit,
	editBlocked: Edit,
	pickBackUp: Undo,
	reply: Reply,
	report: Flag,
};

const SWELL = spring({ dampingRatio: 0.55, stiffness: 600 });
const CELL = 44;
const PILL_W = CELL * REACTIONS.length + 12;
const STRIP_W = PILL_W + 8 + STRIP_PILL_H;
/** Room round the strip for its shadow and a swelled emoji: a Compose host clips at its bounds. */
const PAD_X = 8;
const PAD_Y = 26;

export const NATIVE_MENU = {
	/** Android has no panel: its actions live in the contextual bar. */
	Actions: null as typeof GlassActions | null,
	contextBar: true as boolean,
	Grid: null as typeof GlassEmojiGrid | null,
	sheet: true as boolean,
};

export function NativeStrip({
	m,
	onReact,
	onMore,
	disabled,
	hover,
}: StripProps) {
	const fg = useTokenColor("foreground");
	const accent = useTokenColor("accent");
	const container = useTokenColor("surface");
	const cell = CELL;
	return (
		<ThemedHost
			style={{
				height: STRIP_PILL_H + PAD_Y * 2,
				marginHorizontal: -PAD_X,
				marginVertical: -PAD_Y,
				width: STRIP_W + PAD_X * 2,
			}}
		>
			<Row
				horizontalArrangement={{ spacedBy: 8 }}
				modifiers={[padding(PAD_X, PAD_Y, PAD_X, PAD_Y)]}
				verticalAlignment="center"
			>
				<Surface
					color={container}
					shadowElevation={6}
					shape={Shape.Pill({})}
					tonalElevation={3}
				>
					<Row
						horizontalArrangement="center"
						modifiers={[size(PILL_W, STRIP_PILL_H)]}
						verticalAlignment="center"
					>
						{REACTIONS.map((e, i) => {
							const on = m.reactions?.some((r) => r.mine && r.emoji === e);
							const lit = hover === i;
							return (
								<Box
									contentAlignment="center"
									key={e}
									modifiers={[
										size(cell, cell),
										clip(Shapes.Circle),
										background(on ? `${accent}40` : "transparent"),
										graphicsLayer({
											alpha: disabled ? 0.45 : 1,
											scaleX: animated(lit ? 1.45 : 1, SWELL),
											scaleY: animated(lit ? 1.45 : 1, SWELL),
											translationY: animated(lit ? -10 : 0, SWELL),
										}),
										clickable(() => !disabled && onReact(e)),
									]}
								>
									<Text style={{ fontSize: 26 }}>{e}</Text>
								</Box>
							);
						})}
					</Row>
				</Surface>
				<Surface
					color={container}
					shadowElevation={6}
					shape={Shape.Pill({})}
					tonalElevation={3}
				>
					<Box
						contentAlignment="center"
						modifiers={[
							size(STRIP_PILL_H, STRIP_PILL_H),
							graphicsLayer({
								scaleX: animated(hover === REACTIONS.length ? 1.2 : 1, SWELL),
								scaleY: animated(hover === REACTIONS.length ? 1.2 : 1, SWELL),
							}),
							clickable(() => !disabled && onMore()),
						]}
					>
						<Icon size={22} source={Add} tint={fg} />
					</Box>
				</Surface>
			</Row>
		</ThemedHost>
	);
}

/** Google Messages' contextual bar: it covers the thread's header while a bubble is selected. */
export function ContextBar({
	items,
	offline,
	onRun,
	onClose,
	top,
}: {
	items: MenuItem[];
	offline: boolean;
	onRun: (item: MenuItem) => void;
	onClose: () => void;
	top: number;
}) {
	const fg = useTokenColor("foreground");
	const danger = useTokenColor("danger-ink");
	const bar = useTokenColor("surface-secondary");
	const shown = items.filter((it) => it.action !== "report");
	const report = items.find((it) => it.action === "report");
	const all = report ? [...shown, report] : shown;
	return (
		<View
			className="absolute top-0 right-0 left-0"
			style={{
				backgroundColor: bar,
				height: top + NATIVE_BAR_H,
				paddingTop: top,
			}}
		>
			<ThemedHost style={{ height: NATIVE_BAR_H, width: "100%" }}>
				<TopAppBar
					colors={{
						actionIconContentColor: fg,
						containerColor: bar,
						navigationIconContentColor: fg,
						titleContentColor: fg,
					}}
					windowInsets={{ bottom: 0, end: 0, start: 0, top: 0 }}
				>
					<TopAppBar.NavigationIcon>
						<IconButton onClick={onClose}>
							<Icon source={Close} tint={fg} />
						</IconButton>
					</TopAppBar.NavigationIcon>
					<TopAppBar.Title>
						<Text style={{ typography: "titleLarge" }}>
							{offline ? "Offline" : "1 selected"}
						</Text>
					</TopAppBar.Title>
					<TopAppBar.Actions>
						{all.map((it) => (
							<IconButton
								enabled={!(it.needsConnection && offline)}
								key={it.action}
								onClick={() => onRun(it)}
							>
								<Icon source={ICON[it.action]} tint={it.danger ? danger : fg} />
							</IconButton>
						))}
					</TopAppBar.Actions>
				</TopAppBar>
			</ThemedHost>
		</View>
	);
}
