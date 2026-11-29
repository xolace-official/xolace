import { HStack, Link, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import {
	background,
	clipShape,
	containerBackground,
	dynamicTypeSize,
	font,
	foregroundStyle,
	frame,
	lineLimit,
	minimumScaleFactor,
	padding,
	widgetURL,
} from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";
import { type WidgetPayload, welcomePayload } from "./payload";
import { XOLACE_WIDGET_KIND } from "./widget-kind";

/**
 * The Xolace home-screen widget on iOS (SwiftUI through @expo/ui). This
 * function is turned into a string and runs in the widget's own runtime: it
 * can use only its props, the environment and @expo/ui, nothing it imports or
 * closes over. Small: the short headline, and the whole widget opens the quick
 * action (small widgets can't hold links). Medium: the full headline, a quiet
 * line, and the quick action as its own link. Every headline but a fact or
 * neutral one is a sentence (a follow-up's may be the card's own words), so it
 * draws smaller, over more lines.
 */
function XolaceWidget(props: WidgetPayload, environment: WidgetEnvironment) {
	"use no memo";
	"widget";

	const colors =
		environment.colorScheme === "dark"
			? props.palette.dark
			: props.palette.light;
	const isSmall = environment.widgetFamily === "systemSmall";
	const isSentence = props.kind !== "fact" && props.kind !== "neutral";

	const brand = (
		<Text
			modifiers={[
				font({ textStyle: "caption", weight: "semibold" }),
				foregroundStyle(colors.muted),
				lineLimit(1),
			]}
		>
			Xolace
		</Text>
	);

	const pill = (
		<Text
			modifiers={[
				font({ textStyle: "subheadline", weight: "semibold" }),
				foregroundStyle(colors.onAccent),
				lineLimit(1),
				minimumScaleFactor(0.7),
				padding({ horizontal: 14, vertical: 7 }),
				background(colors.accent),
				clipShape("capsule"),
			]}
		>
			{props.actionLabel}
		</Text>
	);

	if (isSmall) {
		return (
			<VStack
				alignment="leading"
				modifiers={[
					containerBackground(colors.background, "widget"),
					frame({
						alignment: "topLeading",
						maxHeight: 10_000,
						maxWidth: 10_000,
					}),
					dynamicTypeSize({ max: "accessibility1" }),
					widgetURL(props.actionUrl),
				]}
				spacing={4}
			>
				{brand}
				<Spacer minLength={0} />
				<Text
					modifiers={[
						font({
							textStyle: isSentence ? "title3" : "title",
							weight: "bold",
						}),
						foregroundStyle(colors.foreground),
						lineLimit(isSentence ? 3 : 2),
						minimumScaleFactor(isSentence ? 0.7 : 0.5),
					]}
				>
					{props.headlineShort}
				</Text>
				<Spacer minLength={0} />
				{pill}
			</VStack>
		);
	}

	return (
		<HStack
			alignment="bottom"
			modifiers={[
				containerBackground(colors.background, "widget"),
				frame({ alignment: "topLeading", maxHeight: 10_000, maxWidth: 10_000 }),
				dynamicTypeSize({ max: "accessibility1" }),
				widgetURL(props.url),
			]}
			spacing={12}
		>
			<VStack alignment="leading" spacing={4}>
				{brand}
				<Spacer minLength={0} />
				<Text
					modifiers={[
						font(
							isSentence
								? { textStyle: "title3", weight: "semibold" }
								: { textStyle: "largeTitle", weight: "bold" }
						),
						foregroundStyle(colors.foreground),
						lineLimit(isSentence ? 3 : 2),
						minimumScaleFactor(isSentence ? 0.7 : 0.5),
					]}
				>
					{props.headline}
				</Text>
				{props.detail ? (
					<Text
						modifiers={[
							font({ textStyle: "footnote" }),
							foregroundStyle(colors.muted),
							lineLimit(2),
							minimumScaleFactor(0.7),
						]}
					>
						{props.detail}
					</Text>
				) : null}
			</VStack>
			<Spacer minLength={0} />
			<Link destination={props.actionUrl}>{pill}</Link>
		</HStack>
	);
}

export default createWidget(XOLACE_WIDGET_KIND, XolaceWidget, welcomePayload());
