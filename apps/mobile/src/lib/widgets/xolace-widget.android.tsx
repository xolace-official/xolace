import { Button, Column, Row, Spacer, Text } from "@expo/ui/jetpack-compose";
import {
	background,
	cornerRadius,
	fillMaxSize,
	height,
	padding,
	paddingAll,
} from "@expo/ui/jetpack-compose/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";
import { type WidgetPayload, welcomePayload } from "./payload";
import { XOLACE_WIDGET_KIND } from "./widget-kind";

/**
 * The Xolace home-screen widget on Android (Glance through @expo/ui). Like the
 * iOS layout, this function becomes a string and runs in the widget's own
 * runtime: only its props, the environment and @expo/ui.
 *
 * Android tells a layout neither the widget's size nor anything but the colour
 * scheme, so one layout fits small and medium. Only a `Button` can be tapped;
 * its `url` (our expo-widgets patch, expo/expo#51766) opens the app straight
 * from the tap. @expo/ui's types don't know `url` yet, so it goes in a spread;
 * the Button forwards it to the native view. A Button whose children are all
 * text draws as a Material button, so each wraps a layout.
 */
function XolaceWidget(props: WidgetPayload, environment: WidgetEnvironment) {
	"use no memo";
	"widget";

	const colors =
		environment.colorScheme === "dark"
			? props.palette.dark
			: props.palette.light;
	// Every headline but a fact or neutral is a sentence (a follow-up's may be
	// the card's own words), drawn smaller over more lines.
	const isSentence = props.kind !== "fact" && props.kind !== "neutral";

	return (
		<Button {...{ url: props.url }} modifiers={[fillMaxSize()]}>
			<Column
				modifiers={[
					fillMaxSize(),
					cornerRadius(24),
					background(colors.background),
					paddingAll(16),
				]}
				verticalArrangement="center"
			>
				<Text
					color={colors.muted}
					maxLines={1}
					style={{ fontSize: 12, fontWeight: "600" }}
				>
					Xolace
				</Text>
				<Spacer modifiers={[height(4)]} />
				<Text
					color={colors.foreground}
					maxLines={isSentence ? 3 : 2}
					style={{ fontSize: isSentence ? 18 : 24, fontWeight: "bold" }}
				>
					{props.headline}
				</Text>
				{props.detail ? (
					<Text color={colors.muted} maxLines={1} style={{ fontSize: 13 }}>
						{props.detail}
					</Text>
				) : null}
				<Spacer modifiers={[height(10)]} />
				<Button {...{ url: props.actionUrl }}>
					<Row
						modifiers={[
							cornerRadius(16),
							background(colors.accent),
							padding(14, 7, 14, 7),
						]}
					>
						<Text
							color={colors.onAccent}
							maxLines={1}
							style={{ fontSize: 14, fontWeight: "bold" }}
						>
							{props.actionLabel}
						</Text>
					</Row>
				</Button>
			</Column>
		</Button>
	);
}

export default createWidget(XOLACE_WIDGET_KIND, XolaceWidget, welcomePayload());
