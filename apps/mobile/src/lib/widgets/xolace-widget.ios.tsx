import {
	AccessoryWidgetBackground,
	Circle,
	HStack,
	Image,
	Link,
	Spacer,
	Text,
	VStack,
	ZStack,
} from "@expo/ui/swift-ui";
import {
	accessibilityElement,
	accessibilityLabel,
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
	strokeBorder,
	widgetURL,
} from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";
import { type WidgetPayload, welcomePayload } from "./payload";
import type { XolaceWidgetConfiguration } from "./widget-configuration";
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
 *
 * The lock screen (#955): a circle with the streak, a rectangle with the
 * lock-screen headline (the whole widget opens the quick action) and an inline
 * line beside the date. iOS draws them in one tint (vibrant, or the tinted
 * and clear looks) and dims them on the always-on display, so they use no
 * palette colours: only the primary and secondary styles it maps itself.
 * Their container background is clear because iOS removes it there anyway.
 *
 * Pinned (#956, iOS 17+): a placed widget whose settings pin it to one thing
 * draws that thing's view from `props.pinned` over the headline fields, and
 * its chosen quick action opens on any tap. "Xolace chooses" (the default,
 * and every widget placed before pinning) finds no pinned view and draws the
 * headline as before. A small pinned widget also shows its quiet line (the
 * latest badge, or that today counts), since it can't follow Xolace's lead.
 *
 * Large, "your week" (#957): the medium's headline and quick action (or the
 * pinned view and its action, as on every size), over the last 7 days, each
 * showed up or not, today last. A free user's large widget is only the
 * locked state: what the week is, that it's part of Xolace+, and a tap
 * anywhere opens the Plus screen; it ignores any pin. Signed out (or a
 * payload written before #957, which has no week) it draws as the medium.
 */
function XolaceWidget(
	props: WidgetPayload,
	environment: WidgetEnvironment<XolaceWidgetConfiguration>
) {
	"use no memo";
	"widget";

	const show = environment.configuration?.show;
	const pin = show && show !== "xolace" ? props.pinned?.[show] : undefined;
	const action = pin
		? // "vent" is the setting's default (widget-configuration.ts), repeated
			// here because this function can't import it.
			props.quickActions?.[environment.configuration?.quickAction ?? "vent"]
		: undefined;
	const view =
		pin && action
			? {
					...props,
					...pin,
					actionLabel: action.label,
					actionUrl: action.url,
					url: action.url,
				}
			: props;

	const colors =
		environment.colorScheme === "dark"
			? props.palette.dark
			: props.palette.light;
	const family = environment.widgetFamily;
	const isSmall = family === "systemSmall";
	const isQuote = view.kind === "quote";
	const isSentence = view.kind !== "fact" && view.kind !== "neutral";
	// How the headline draws: a quote in serif with the most lines, any other
	// sentence smaller over a few, a fact or neutral line large and short.
	// Inline because this function can't import constants.
	const headlineStyles = {
		fact: {
			lines: { medium: 2, small: 2 },
			medium: { textStyle: "largeTitle", weight: "bold" },
			minScale: 0.5,
			small: { textStyle: "title", weight: "bold" },
		},
		quote: {
			lines: { medium: 4, small: 5 },
			medium: { design: "serif", textStyle: "headline", weight: "medium" },
			minScale: 0.7,
			small: { design: "serif", textStyle: "subheadline", weight: "medium" },
		},
		sentence: {
			lines: { medium: 3, small: 3 },
			medium: { textStyle: "title3", weight: "semibold" },
			minScale: 0.7,
			small: { textStyle: "title3", weight: "bold" },
		},
	} as const;
	let headlineStyle: (typeof headlineStyles)[keyof typeof headlineStyles] =
		headlineStyles.fact;
	if (isQuote) {
		headlineStyle = headlineStyles.quote;
	} else if (isSentence) {
		headlineStyle = headlineStyles.sentence;
	}
	const clearBackground = containerBackground("#00000000", "widget");
	const secondary = foregroundStyle({
		style: "secondary",
		type: "hierarchical",
	});

	if (family === "accessoryInline") {
		return (
			<Text modifiers={[clearBackground, widgetURL(view.url)]}>
				{view.lockInline}
			</Text>
		);
	}

	if (family === "accessoryCircular") {
		return (
			<ZStack
				modifiers={[
					clearBackground,
					dynamicTypeSize({ max: "xxLarge" }),
					accessibilityLabel(view.lockInline),
					widgetURL(view.url),
				]}
			>
				<AccessoryWidgetBackground />
				{view.lockCount ? (
					<VStack spacing={0}>
						<Text
							modifiers={[
								font({ textStyle: "caption2", weight: "semibold" }),
								secondary,
								lineLimit(1),
							]}
						>
							{view.lockCountLabel}
						</Text>
						<Text
							modifiers={[
								font({ design: "rounded", size: 22, weight: "bold" }),
								lineLimit(1),
								minimumScaleFactor(0.5),
								padding({ horizontal: 4 }),
							]}
						>
							{view.lockCount}
						</Text>
					</VStack>
				) : (
					<Text
						modifiers={[
							font({ textStyle: "caption", weight: "semibold" }),
							lineLimit(1),
							minimumScaleFactor(0.6),
							padding({ horizontal: 4 }),
						]}
					>
						Xolace
					</Text>
				)}
			</ZStack>
		);
	}

	if (family === "accessoryRectangular") {
		return (
			<VStack
				alignment="leading"
				modifiers={[
					clearBackground,
					frame({ alignment: "leading", maxHeight: 10_000, maxWidth: 10_000 }),
					dynamicTypeSize({ max: "xxLarge" }),
					widgetURL(view.url),
				]}
				spacing={0}
			>
				<Text
					modifiers={[
						font({ textStyle: "caption", weight: "semibold" }),
						secondary,
						lineLimit(1),
					]}
				>
					Xolace
				</Text>
				<Text
					modifiers={[
						font({ textStyle: "headline" }),
						lineLimit(2),
						minimumScaleFactor(0.8),
					]}
				>
					{view.lockHeadline}
				</Text>
			</VStack>
		);
	}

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

	const pillFor = (label: string) => (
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
			{label}
		</Text>
	);
	const pill = pillFor(view.actionLabel);
	const widgetFrame = frame({
		alignment: "topLeading",
		maxHeight: 10_000,
		maxWidth: 10_000,
	});
	const headlineBlock = (
		<VStack alignment="leading" spacing={4}>
			<Text
				modifiers={[
					font(headlineStyle.medium),
					foregroundStyle(colors.foreground),
					lineLimit(headlineStyle.lines.medium),
					minimumScaleFactor(headlineStyle.minScale),
				]}
			>
				{view.headline}
			</Text>
			{view.detail ? (
				<Text
					modifiers={[
						font({ textStyle: "footnote" }),
						foregroundStyle(colors.muted),
						lineLimit(2),
						minimumScaleFactor(0.7),
					]}
				>
					{view.detail}
				</Text>
			) : null}
		</VStack>
	);

	if (family === "systemLarge") {
		const week = props.week;
		if (week?.state === "locked") {
			return (
				<VStack
					alignment="leading"
					modifiers={[
						containerBackground(colors.background, "widget"),
						widgetFrame,
						dynamicTypeSize({ max: "accessibility1" }),
						widgetURL(week.url),
					]}
					spacing={8}
				>
					{brand}
					<Spacer minLength={0} />
					<Image color={colors.accent} size={24} systemName="lock.fill" />
					<Text
						modifiers={[
							font({ textStyle: "title2", weight: "bold" }),
							foregroundStyle(colors.foreground),
							lineLimit(1),
						]}
					>
						{week.title}
					</Text>
					<Text
						modifiers={[
							font({ textStyle: "body" }),
							foregroundStyle(colors.muted),
							lineLimit(4),
							minimumScaleFactor(0.8),
						]}
					>
						{week.summary}
					</Text>
					<Spacer minLength={0} />
					{pillFor(week.actionLabel)}
				</VStack>
			);
		}
		return (
			<VStack
				alignment="leading"
				modifiers={[
					containerBackground(colors.background, "widget"),
					widgetFrame,
					dynamicTypeSize({ max: "accessibility1" }),
					widgetURL(view.url),
				]}
				spacing={12}
			>
				{brand}
				{headlineBlock}
				<Spacer minLength={0} />
				{week?.state === "open" ? (
					<VStack
						alignment="leading"
						modifiers={[
							accessibilityElement("ignore"),
							accessibilityLabel(week.spoken),
						]}
						spacing={8}
					>
						<Text
							modifiers={[
								font({ textStyle: "caption", weight: "semibold" }),
								foregroundStyle(colors.muted),
								lineLimit(1),
							]}
						>
							{week.title}
						</Text>
						<HStack spacing={0}>
							{week.days.map((day, position) => (
								<VStack
									// The days have no ids or dates (the payload leaves them
									// out), and their initials repeat: each is its place.
									key={position}
									modifiers={[frame({ maxWidth: 10_000 })]}
									spacing={6}
								>
									<ZStack modifiers={[frame({ height: 30, width: 30 })]}>
										{day.showedUp ? (
											<Circle modifiers={[foregroundStyle(colors.accent)]} />
										) : (
											// A ring: a clear circle (it would fill with the foreground
											// style) with a circular border (rectangular by default).
											<Circle
												modifiers={[
													foregroundStyle("#00000000"),
													strokeBorder({
														content: colors.muted,
														shape: "circle",
														style: { lineWidth: 1.5 },
													}),
												]}
											/>
										)}
										{day.showedUp ? (
											<Image
												color={colors.onAccent}
												size={13}
												systemName="checkmark"
											/>
										) : null}
									</ZStack>
									<Text
										modifiers={[
											font({
												textStyle: "caption",
												weight: day.today ? "bold" : "regular",
											}),
											foregroundStyle(
												day.today ? colors.foreground : colors.muted
											),
											lineLimit(1),
										]}
									>
										{day.label}
									</Text>
								</VStack>
							))}
						</HStack>
						<Text
							modifiers={[
								font({ textStyle: "footnote" }),
								foregroundStyle(colors.muted),
								lineLimit(1),
								minimumScaleFactor(0.8),
							]}
						>
							{week.summary}
						</Text>
					</VStack>
				) : null}
				<Spacer minLength={0} />
				<Link destination={view.actionUrl}>{pill}</Link>
			</VStack>
		);
	}

	if (isSmall) {
		return (
			<VStack
				alignment="leading"
				modifiers={[
					containerBackground(colors.background, "widget"),
					widgetFrame,
					dynamicTypeSize({ max: "accessibility1" }),
					widgetURL(view.actionUrl),
				]}
				spacing={4}
			>
				{brand}
				<Spacer minLength={0} />
				<Text
					modifiers={[
						font(headlineStyle.small),
						foregroundStyle(colors.foreground),
						lineLimit(headlineStyle.lines.small),
						minimumScaleFactor(headlineStyle.minScale),
					]}
				>
					{view.headlineShort}
				</Text>
				{pin && !isQuote && view.detail ? (
					<Text
						modifiers={[
							font({ textStyle: "caption" }),
							foregroundStyle(colors.muted),
							lineLimit(1),
							minimumScaleFactor(0.8),
						]}
					>
						{view.detail}
					</Text>
				) : null}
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
				widgetFrame,
				dynamicTypeSize({ max: "accessibility1" }),
				widgetURL(view.url),
			]}
			spacing={12}
		>
			<VStack alignment="leading" spacing={4}>
				{brand}
				<Spacer minLength={0} />
				{headlineBlock}
			</VStack>
			<Spacer minLength={0} />
			<Link destination={view.actionUrl}>{pill}</Link>
		</HStack>
	);
}

export default createWidget<WidgetPayload, XolaceWidgetConfiguration>(
	XOLACE_WIDGET_KIND,
	XolaceWidget,
	welcomePayload()
);
