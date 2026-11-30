import {
	Box,
	Button,
	Column,
	Row,
	Spacer,
	Text,
} from "@expo/ui/jetpack-compose";
import {
	background,
	cornerRadius,
	fillMaxSize,
	height,
	padding,
	paddingAll,
	size,
	width,
} from "@expo/ui/jetpack-compose/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";
import { type WidgetPayload, welcomePayload } from "./payload";
import { XOLACE_WIDGET_KIND } from "./widget-kind";

/**
 * What Android hands the layout: the colour scheme, and the widget's size in
 * dp from our expo-widgets patch (#957). Absent on a build without it.
 */
type AndroidEnvironment = WidgetEnvironment & {
	widgetSize?: { width: number; height: number };
};

/**
 * The Xolace home-screen widget on Android (Glance through @expo/ui). Like the
 * iOS layout, this function becomes a string and runs in the widget's own
 * runtime: only its props, the environment and @expo/ui.
 *
 * One widget the user resizes, so the layout picks by the size it's given:
 * - compact, near the 110 dp minimum: the short headline on one line and the
 *   action, with no brand line and less padding, so nothing is cut off at
 *   large font scales (the heights are dp; the text is sp and grows);
 * - regular (small and medium): the headline, its quiet line and the action;
 * - large, "your week" (#957): the headline over the last 7 days for Plus.
 *   For a free user the headline and its action stay (stretching a widget is
 *   not choosing the Plus one, unlike iOS's large family), with a locked
 *   line under it that opens the Plus screen. Signed out it draws as regular.
 *
 * Only a `Button` can be tapped; its `url` (our expo-widgets patch,
 * expo/expo#51766) opens the app straight from the tap. @expo/ui's types don't
 * know `url` yet, so it goes in a spread; the Button forwards it to the native
 * view. A Button whose children are all text draws as a Material button, so
 * each wraps a layout. Glance has no border or weight here: a day not showed
 * up is a ring drawn as two circles, and each day's column gets an explicit
 * width. With no weight there's no spacer that grows, so the large layout
 * pins its action to the bottom (as iOS does) by stacking two full-size
 * layers in a Box: the content from the top, with room kept for the action,
 * and the action from the bottom.
 */
function XolaceWidget(props: WidgetPayload, environment: AndroidEnvironment) {
	"use no memo";
	"widget";

	const colors =
		environment.colorScheme === "dark"
			? props.palette.dark
			: props.palette.light;
	// Inline because this function can't import constants. The heights are dp,
	// the font sizes sp (they grow with the font scale; the heights don't).
	const sizes = {
		compactBelowHeight: 150,
		largeFromHeight: 280,
		largeFromWidth: 220,
		padding: { compact: 10, regular: 16 },
		// Under the large layout's content, for the action pinned below it: the
		// pill's height at the largest font scale, and a gap.
		pinnedActionRoom: 60,
	} as const;
	const widgetSize = environment.widgetSize;
	const compact = (widgetSize?.height ?? 1000) < sizes.compactBelowHeight;
	const large =
		!!widgetSize &&
		widgetSize.height >= sizes.largeFromHeight &&
		widgetSize.width >= sizes.largeFromWidth;
	const inset = compact ? sizes.padding.compact : sizes.padding.regular;
	// A payload written before #957 has no week.
	const week = large ? props.week : undefined;
	const showsWeek = week?.state === "open" || week?.state === "locked";
	// Every headline but a fact or neutral is a sentence (a follow-up's may be
	// the card's own words), drawn smaller over more lines.
	const isSentence = props.kind !== "fact" && props.kind !== "neutral";
	let headlineLines = isSentence ? 3 : 2;
	if (compact) {
		headlineLines = 1;
	} else if (showsWeek) {
		headlineLines = 2;
	}
	let headlineSize = isSentence ? 18 : 24;
	if (compact) {
		headlineSize = isSentence ? 15 : 20;
	}

	const pill = (label: string, url: string) => (
		<Button {...{ url }}>
			<Row
				modifiers={[
					cornerRadius(16),
					background(colors.accent),
					compact ? padding(12, 5, 12, 5) : padding(14, 7, 14, 7),
				]}
			>
				<Text
					color={colors.onAccent}
					maxLines={1}
					style={{ fontSize: compact ? 13 : 14, fontWeight: "bold" }}
				>
					{label}
				</Text>
			</Row>
		</Button>
	);
	const weekTitle = week ? (
		<Text
			color={colors.muted}
			maxLines={1}
			style={{ fontSize: 12, fontWeight: "600" }}
		>
			{week.state === "locked" ? `🔒 ${week.title}` : week.title}
		</Text>
	) : null;

	const dayWidth = widgetSize ? (widgetSize.width - 2 * inset) / 7 : 0;
	const dot = 28;
	const ring = 2;

	// A Column, not a fragment: this function can't import React's Fragment.
	const content = (
		<Column>
			{compact ? null : (
				<Column>
					<Text
						color={colors.muted}
						maxLines={1}
						style={{ fontSize: 12, fontWeight: "600" }}
					>
						Xolace
					</Text>
					<Spacer modifiers={[height(4)]} />
				</Column>
			)}
			<Text
				color={colors.foreground}
				maxLines={headlineLines}
				style={{ fontSize: headlineSize, fontWeight: "bold" }}
			>
				{compact ? props.headlineShort : props.headline}
			</Text>
			{props.detail && !compact && !showsWeek ? (
				<Text color={colors.muted} maxLines={1} style={{ fontSize: 13 }}>
					{props.detail}
				</Text>
			) : null}
			{week?.state === "locked" ? (
				<Button {...{ url: week.url }}>
					<Column>
						<Spacer modifiers={[height(14)]} />
						{weekTitle}
						<Spacer modifiers={[height(2)]} />
						<Text color={colors.muted} maxLines={2} style={{ fontSize: 13 }}>
							{week.summary}
						</Text>
					</Column>
				</Button>
			) : null}
			{week?.state === "open" ? (
				<Column>
					<Spacer modifiers={[height(14)]} />
					{weekTitle}
					<Spacer modifiers={[height(8)]} />
					<Row>
						{week.days.map((day, position) => (
							<Column
								horizontalAlignment="center"
								// The days have no ids or dates (the payload leaves them
								// out), and their initials repeat: each is its place.
								key={position}
								modifiers={[width(dayWidth)]}
							>
								<Box
									contentAlignment="center"
									modifiers={[
										size(dot, dot),
										cornerRadius(dot / 2),
										background(day.showedUp ? colors.accent : colors.muted),
									]}
								>
									{day.showedUp ? (
										<Text
											color={colors.onAccent}
											maxLines={1}
											style={{ fontSize: 13, fontWeight: "bold" }}
										>
											✓
										</Text>
									) : (
										<Box
											modifiers={[
												size(dot - 2 * ring, dot - 2 * ring),
												cornerRadius(dot / 2 - ring),
												background(colors.background),
											]}
										/>
									)}
								</Box>
								<Spacer modifiers={[height(4)]} />
								<Text
									color={day.today ? colors.foreground : colors.muted}
									maxLines={1}
									style={{
										fontSize: 12,
										fontWeight: day.today ? "bold" : "normal",
									}}
								>
									{day.label}
								</Text>
							</Column>
						))}
					</Row>
					<Spacer modifiers={[height(8)]} />
					<Text color={colors.muted} maxLines={1} style={{ fontSize: 13 }}>
						{week.summary}
					</Text>
				</Column>
			) : null}
		</Column>
	);
	const action = pill(props.actionLabel, props.actionUrl);
	const card = [cornerRadius(24), background(colors.background)];

	if (showsWeek) {
		return (
			<Button {...{ url: props.url }} modifiers={[fillMaxSize()]}>
				<Box modifiers={[fillMaxSize(), ...card]}>
					<Column
						modifiers={[
							fillMaxSize(),
							padding(inset, inset, inset, inset + sizes.pinnedActionRoom),
						]}
						verticalArrangement="top"
					>
						{content}
					</Column>
					<Column
						modifiers={[fillMaxSize(), paddingAll(inset)]}
						verticalArrangement="bottom"
					>
						{action}
					</Column>
				</Box>
			</Button>
		);
	}

	return (
		<Button {...{ url: props.url }} modifiers={[fillMaxSize()]}>
			<Column
				modifiers={[fillMaxSize(), ...card, paddingAll(inset)]}
				verticalArrangement="center"
			>
				{content}
				<Spacer modifiers={[height(compact ? 6 : 12)]} />
				{action}
			</Column>
		</Button>
	);
}

export default createWidget(XOLACE_WIDGET_KIND, XolaceWidget, welcomePayload());
