import {
	AccessoryWidgetBackground,
	Circle,
	HStack,
	Image,
	Rectangle,
	Spacer,
	Text,
	VStack,
	ZStack,
} from "@expo/ui/swift-ui";
import {
	accessibilityElement,
	accessibilityHidden,
	accessibilityLabel,
	aspectRatio,
	clipShape,
	containerBackground,
	dynamicTypeSize,
	font,
	foregroundStyle,
	frame,
	lineLimit,
	minimumScaleFactor,
	offset,
	padding,
	resizable,
	shadow,
	strokeBorder,
	widgetAccentedRenderingMode,
	widgetURL,
} from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";
import {
	initialQuickActionPayload,
	type QuickActionPayload,
} from "./quick-action-payload";
import type { QuickActionWidgetConfiguration } from "./widget-configuration";
import { QUICK_ACTION_WIDGET_KIND } from "./widget-kind";

/**
 * The quick-action widget on iOS: one tap to the action its settings pick
 * (Talk by default), like a shortcut on the lock screen. It says nothing
 * about the user, only the action. Like the Xolace widget's layout it is a
 * `'widget'` function that runs in the widget's own runtime, so it can use
 * only its props, the environment and @expo/ui.
 *
 * The lock screen: a frosted circle with the action's symbol, and a frosted
 * card with the symbol beside the action's name and its line ("Talk", "Say it
 * out loud"). One tint, so only the primary and secondary styles.
 *
 * The home screen (small): the Xolace widget's frosted glass, in the action's
 * colours, the symbol in a glass circle, Flux in the corner in a pose for the
 * action, and the name and line along the bottom.
 */
function QuickActionWidget(
	props: QuickActionPayload,
	environment: WidgetEnvironment<QuickActionWidgetConfiguration>
) {
	"use no memo";
	"widget";

	// Written by whichever app version last ran: a field added since may be missing.
	const stored: Partial<QuickActionPayload> = props;
	// A widget placed before its settings existed comes without them.
	const configuration: Partial<QuickActionWidgetConfiguration> | undefined =
		environment.configuration;
	const choice = configuration?.action ?? "talk";
	const tile = stored.actions?.[choice] ?? stored.actions?.talk;
	const label = tile?.label ?? "";
	const line = tile?.line ?? "";
	const url = tile?.url ?? "";
	const symbols = {
		checkIn: "bubble.left.fill",
		sit: "leaf.fill",
		talk: "waveform",
		vent: "wind",
	} as const;
	const symbol = symbols[choice] ?? symbols.talk;
	const family = environment.widgetFamily;
	const clearBackground = containerBackground("#00000000", "widget");

	if (family === "accessoryCircular") {
		return (
			<ZStack
				modifiers={[
					clearBackground,
					accessibilityElement("ignore"),
					accessibilityLabel(label),
					widgetURL(url),
				]}
			>
				<AccessoryWidgetBackground />
				<Image size={26} systemName={symbol} />
			</ZStack>
		);
	}

	if (family === "accessoryRectangular") {
		return (
			<ZStack
				modifiers={[
					clearBackground,
					dynamicTypeSize({ max: "xxLarge" }),
					widgetURL(url),
				]}
			>
				{/* iOS draws the rectangle's frost square-cornered: round it like a card. */}
				<AccessoryWidgetBackground
					modifiers={[clipShape("roundedRectangle", 16)]}
				/>
				<HStack modifiers={[padding({ horizontal: 12 })]} spacing={10}>
					<Image
						modifiers={[accessibilityHidden(true)]}
						size={24}
						systemName={symbol}
					/>
					<VStack
						alignment="leading"
						modifiers={[frame({ alignment: "leading", maxWidth: 10_000 })]}
						spacing={0}
					>
						<Text
							modifiers={[
								font({
									design: "rounded",
									textStyle: "headline",
									weight: "bold",
								}),
								lineLimit(1),
								minimumScaleFactor(0.7),
							]}
						>
							{label}
						</Text>
						<Text
							modifiers={[
								font({ textStyle: "footnote", weight: "medium" }),
								foregroundStyle({ style: "secondary", type: "hierarchical" }),
								lineLimit(1),
								minimumScaleFactor(0.8),
							]}
						>
							{line}
						</Text>
					</VStack>
				</HStack>
			</ZStack>
		);
	}

	// ---- The home screen (small): frosted glass in the action's colours ----
	const dark = environment.colorScheme === "dark";
	// The tinted and clear home screens draw in one tint: no colour field.
	const fullColor =
		!environment.widgetRenderingMode ||
		environment.widgetRenderingMode === "fullColor";
	// Each action's glows and Flux's pose; the Xolace widget's `tones`, inline
	// because this function can't import constants.
	const looks = {
		checkIn: {
			dark: ["#8f6dff", "#c9a8ff", "#4b3bb8"],
			light: ["#b9a4ff", "#ffc9e6", "#9cc6ff"],
			pose: "flux-wave.png",
		},
		sit: {
			dark: ["#3f7cc4", "#7fb0e8", "#6b4ee6"],
			light: ["#a9d0ff", "#c8b8ff", "#b5f0e0"],
			pose: "flux-stones.png",
		},
		talk: {
			dark: ["#6b4ee6", "#ec7a66", "#2d5fa8"],
			light: ["#cdbdff", "#ffc7b3", "#bcd6ff"],
			pose: "flux-whisper.png",
		},
		vent: {
			dark: ["#f5934f", "#f5b04f", "#a8456b"],
			light: ["#ffc08a", "#ffd9a0", "#f7a6c1"],
			pose: "flux-fire.png",
		},
	} as const;
	const look = looks[choice] ?? looks.talk;
	const [glowA, glowB, glowC] = dark ? look.dark : look.light;
	const ink = dark ? "#FFFFFF" : "#1D1830";
	const inkSoft = dark ? "#FFFFFFB8" : "#1D1830B3";
	const glassFill = dark ? "#FFFFFF29" : "#FFFFFF8C";
	const glassEdge = dark ? "#FFFFFF4D" : "#FFFFFFF2";
	const glassShadow = dark ? "#0000002E" : "#3C285A1F";
	const artDirectory = stored.artDirectory ?? "";
	const margins = environment.widgetContentMargins ?? {
		bottom: 16,
		leading: 16,
		top: 16,
		trailing: 16,
	};
	/** A soft round glow of one colour, fading out from `center` (0–1 of the widget). */
	const glow = (color: string, center: { x: number; y: number }) => (
		<Rectangle
			modifiers={[
				foregroundStyle({
					center,
					colors: [color, `${color}00`],
					endRadius: 110,
					startRadius: 0,
					type: "radialGradient",
				}),
			]}
		/>
	);
	// The field fills the whole widget, margins too: negative padding undoes them.
	const field = fullColor ? (
		<ZStack
			modifiers={[
				padding({
					bottom: -margins.bottom,
					leading: -margins.leading,
					top: -margins.top,
					trailing: -margins.trailing,
				}),
				accessibilityHidden(true),
			]}
		>
			{glow(glowA, { x: 0.15, y: 0.18 })}
			{glow(glowB, { x: 0.95, y: 0.24 })}
			{glow(glowC, { x: 0.58, y: 0.98 })}
		</ZStack>
	) : null;
	// Flux in the top corner, beside the symbol, a soft light behind him. The
	// zero-minimum frame and zero-size glow keep him from growing the widget.
	const flux = artDirectory ? (
		<ZStack
			alignment="topTrailing"
			modifiers={[
				frame({
					alignment: "topTrailing",
					maxHeight: 10_000,
					maxWidth: 10_000,
					minHeight: 0,
					minWidth: 0,
				}),
				offset({ x: 8, y: -8 }),
				accessibilityHidden(true),
			]}
		>
			<ZStack>
				<Circle
					modifiers={[
						foregroundStyle({
							center: { x: 0.5, y: 0.5 },
							colors: [dark ? "#FFFFFF57" : "#FFFFFFE6", "#FFFFFF00"],
							endRadius: 54,
							startRadius: 0,
							type: "radialGradient",
						}),
						frame({ height: 108, width: 108 }),
						frame({ height: 0, width: 0 }),
					]}
				/>
				<Image
					modifiers={[
						resizable(),
						aspectRatio({ contentMode: "fit" }),
						frame({ height: 76 }),
						shadow({ color: "#0A041E47", radius: 7, y: 5 }),
						widgetAccentedRenderingMode("accentedDesaturated"),
					]}
					uiImage={`${artDirectory}${look.pose}`}
				/>
			</ZStack>
		</ZStack>
	) : null;

	return (
		<ZStack
			alignment="topLeading"
			modifiers={[
				containerBackground(dark ? "#171226" : "#EFE9F8", "widget"),
				dynamicTypeSize({ max: "accessibility1" }),
				widgetURL(url),
			]}
		>
			{field}
			{flux}
			<VStack
				alignment="leading"
				modifiers={[
					frame({
						alignment: "topLeading",
						maxHeight: 10_000,
						maxWidth: 10_000,
					}),
				]}
				spacing={2}
			>
				{/* The action's symbol in a frosted circle. */}
				<ZStack modifiers={[frame({ height: 44, width: 44 })]}>
					<Circle
						modifiers={[
							foregroundStyle(glassFill),
							strokeBorder({
								content: glassEdge,
								shape: "circle",
								style: { lineWidth: 1 },
							}),
							shadow({ color: glassShadow, radius: 9, y: 6 }),
						]}
					/>
					<Image color={ink} size={20} systemName={symbol} />
				</ZStack>
				<Spacer minLength={0} />
				<Text
					modifiers={[
						font({ design: "rounded", textStyle: "title2", weight: "bold" }),
						foregroundStyle(ink),
						lineLimit(1),
						minimumScaleFactor(0.7),
					]}
				>
					{label}
				</Text>
				<Text
					modifiers={[
						font({ textStyle: "footnote", weight: "medium" }),
						foregroundStyle(inkSoft),
						lineLimit(2),
						minimumScaleFactor(0.8),
					]}
				>
					{line}
				</Text>
			</VStack>
		</ZStack>
	);
}

export default createWidget<QuickActionPayload, QuickActionWidgetConfiguration>(
	QUICK_ACTION_WIDGET_KIND,
	QuickActionWidget,
	initialQuickActionPayload()
);
