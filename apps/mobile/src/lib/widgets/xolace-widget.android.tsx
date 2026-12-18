import {
	Box,
	Button,
	Column,
	Image,
	Row,
	Spacer,
	Text,
} from "@expo/ui/jetpack-compose";
import {
	background,
	cornerRadius,
	fillMaxSize,
	fillMaxWidth,
	height,
	openURL,
	padding,
	paddingAll,
	size,
	width,
} from "@expo/ui/jetpack-compose/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";
import type { ReactNode } from "react";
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
 * The same frosted glass as iOS: a soft field in the headline's colours,
 * frosted pills and panels over it, an eyebrow naming the kind of thing, and
 * Flux in the corner the words leave. Glance can't draw gradients, so the
 * field and Flux's glow are images the app copies beside Flux's poses
 * (`widget-art.ts`, drawn by `bun run widget-art`); until it has (no
 * `artDirectory`), the widget draws on the plain base colour without Flux.
 *
 * One widget the user resizes, so the layout picks by the size it's given:
 * - compact, near the 110 dp minimum: the short headline on one line and the
 *   action, nothing else, so nothing is cut off at large font scales (the
 *   heights are dp; the text is sp and grows);
 * - small (regular height, narrow): the eyebrow and short headline up top,
 *   the action at the bottom, Flux in the corner for a badge or a fact only,
 *   as on iOS;
 * - medium (regular height, wide): the eyebrow and streak up top, the
 *   headline, its quiet line and the action at the bottom, Flux beside them;
 * - large, "your week" (#957): the headline over the last 7 days for Plus,
 *   Flux in the top corner. For a free user the headline and its action stay
 *   (stretching a widget is not choosing the Plus one, unlike iOS's large
 *   family), with a locked panel that opens the Plus screen. Signed out it
 *   draws as medium.
 *
 * Only a `Button` can be tapped; its `openURL` modifier opens the app straight
 * from the tap's own PendingIntent. It stays in this app only because our
 * expo-widgets patch sets the intent's package (`setPackage`): every variant
 * shares the `xolace` scheme, so a bump that drops the patch sends an implicit
 * intent, and with two variants installed Android asks which app to open.
 * A Button whose children are all text draws as a Material button, so each
 * wraps a layout. Glance has no weights or flexible spacers, so a layout
 * stacks full-size layers in a Box: the field, Flux in its corner, the words
 * from the top and the action from the bottom.
 */
function XolaceWidget(props: WidgetPayload, environment: AndroidEnvironment) {
	"use no memo";
	"widget";

	const dark = environment.colorScheme === "dark";
	// Inline because this function can't import constants. The heights are dp,
	// the font sizes sp (they grow with the font scale; the heights don't).
	const sizes = {
		compactBelowHeight: 150,
		largeFromHeight: 280,
		largeFromWidth: 220,
		mediumFromWidth: 250,
		padding: { compact: 12, regular: 16 },
	} as const;
	const { widgetSize } = environment;
	const compact = (widgetSize?.height ?? 1000) < sizes.compactBelowHeight;
	const large =
		!!widgetSize &&
		widgetSize.height >= sizes.largeFromHeight &&
		widgetSize.width >= sizes.largeFromWidth;
	// A build without the size patch draws as medium, as it always has.
	const narrow = !!widgetSize && widgetSize.width < sizes.mediumFromWidth;
	const inset = compact ? sizes.padding.compact : sizes.padding.regular;
	// A payload written before #957 has no week.
	const week = large ? props.week : undefined;
	const showsWeek = week?.state === "open" || week?.state === "locked";

	// Per headline: its colour field (`field-<tone>-<scheme>.png`), the deep
	// shade a ticked day's mark takes in the dark, and the pose of Flux in its
	// corner (`widget-art.ts` copies these files; `aspect` is the file's width
	// over its height; `small` when the pose still reads on a small widget).
	const looks = {
		achievement: {
			art: { aspect: 0.988, file: "flux-hearts.png", small: true },
			deep: "#33290a",
			tone: "gold",
		},
		fact: {
			art: { aspect: 1.018, file: "flux-stones.png", small: true },
			deep: "#0e2a40",
			tone: "frost",
		},
		"follow-up": {
			art: { aspect: 0.605, file: "flux-wave.png", small: false },
			deep: "#231a4d",
			tone: "lavender",
		},
		letter: {
			art: { aspect: 0.506, file: "flux-note.png", small: false },
			deep: "#3a1d0e",
			tone: "ember",
		},
		neutral: { art: null, deep: "#231a4d", tone: "lavender" },
		quote: {
			art: { aspect: 0.512, file: "flux-whisper.png", small: false },
			deep: "#1c1638",
			tone: "dusk",
		},
		"streak-at-risk": {
			art: { aspect: 0.574, file: "flux-fire.png", small: false },
			deep: "#3d1420",
			tone: "rose",
		},
	} as const;
	const look = looks[props.kind] ?? looks.neutral;
	const scheme = dark ? "dark" : "light";
	const ink = dark ? "#FFFFFF" : "#1D1830";
	const inkSoft = dark ? "#FFFFFFB8" : "#1D1830B3";
	const glassFill = dark ? "#FFFFFF29" : "#FFFFFF8C";
	const panelFill = dark ? "#FFFFFF1A" : "#FFFFFF6B";
	const base = dark ? "#171226" : "#EFE9F8";

	// "" until the app has copied the art; an old payload has no field at all.
	// Written by whichever app version last ran: a field added since may be missing.
	const stored: Partial<WidgetPayload> = props;
	const artDirectory = stored.artDirectory ?? "";
	const { art } = look;
	const withFlux =
		art !== null && artDirectory !== "" && !compact && (!narrow || art.small);
	let fluxHeight = 0;
	if (withFlux && widgetSize) {
		if (large) {
			fluxHeight = 100;
		} else if (narrow) {
			fluxHeight = Math.min(80, widgetSize.height * 0.5);
		} else {
			fluxHeight = Math.min(140, widgetSize.height * 0.78);
		}
	} else if (withFlux) {
		fluxHeight = 110;
	}
	const fluxWidth = art ? fluxHeight * art.aspect : 0;
	const eyebrow = props.eyebrow || "Xolace";
	const streak = stored.streak ?? "";
	const isQuote = props.kind === "quote";
	// Every headline but a fact or neutral is a sentence (a follow-up's may be
	// the card's own words), drawn smaller over more lines.
	const isSentence = props.kind !== "fact" && props.kind !== "neutral";

	/** The headline colour's field, stretched over the whole widget. */
	const field =
		artDirectory === "" ? null : (
			<Image
				contentScale="fillBounds"
				modifiers={[fillMaxSize()]}
				source={{ uri: `${artDirectory}field-${look.tone}-${scheme}.png` }}
			/>
		);
	/**
	 * Flux in a corner, a soft light behind it (the glow image is drawn so its
	 * centre falls on Flux when both sit in the same corner).
	 */
	const fluxIn = (corner: "bottomEnd" | "topEnd") =>
		art && withFlux ? (
			<Box
				contentAlignment={corner}
				modifiers={[
					fillMaxSize(),
					corner === "topEnd" ? padding(0, 6, 6, 0) : padding(0, 0, 4, 2),
				]}
			>
				<Image
					alpha={dark ? 0.34 : 0.9}
					contentScale="fillBounds"
					modifiers={[size(fluxHeight * 1.45, fluxHeight * 1.45)]}
					source={{ uri: `${artDirectory}flux-glow.png` }}
				/>
				<Image
					contentScale="fit"
					modifiers={[size(fluxWidth, fluxHeight)]}
					source={{ uri: `${artDirectory}${art.file}` }}
				/>
			</Box>
		) : null;

	/** A frosted pill around `label`; `wide` fills the row. */
	const pill = (label: string, url: string, wide = false) => (
		<Button modifiers={wide ? [fillMaxWidth(), openURL(url)] : [openURL(url)]}>
			<Row
				horizontalAlignment="center"
				modifiers={[
					...(wide ? [fillMaxWidth()] : []),
					cornerRadius(18),
					background(glassFill),
					compact || narrow ? padding(12, 6, 12, 6) : padding(16, 8, 16, 8),
				]}
			>
				<Text
					color={ink}
					maxLines={1}
					style={{ fontSize: compact || narrow ? 13 : 14, fontWeight: "bold" }}
				>
					{label}
				</Text>
			</Row>
		</Button>
	);

	const eyebrowRow = (
		<Row verticalAlignment="center">
			<Text
				color={inkSoft}
				maxLines={1}
				style={{ fontSize: 12, fontWeight: "bold" }}
			>
				{eyebrow}
			</Text>
			{!narrow && streak && props.kind !== "fact" ? (
				<Row verticalAlignment="center">
					<Spacer modifiers={[width(6)]} />
					<Row
						modifiers={[
							cornerRadius(10),
							background(glassFill),
							padding(7, 2, 7, 2),
						]}
					>
						<Text
							color={ink}
							maxLines={1}
							style={{ fontSize: 11, fontWeight: "bold" }}
						>
							{`🔥 ${streak}`}
						</Text>
					</Row>
				</Row>
			) : null}
		</Row>
	);

	// The headline: a fact large and short, a quote in italics, any other
	// sentence in between.
	let headlineSize = narrow ? 17 : 19;
	let headlineLines = narrow && withFlux ? 2 : 3;
	if (compact) {
		headlineSize = isSentence ? 15 : 20;
		headlineLines = 1;
	} else if (isQuote) {
		headlineSize = narrow ? 14 : 15;
		headlineLines = narrow ? 4 : 3;
	} else if (!isSentence) {
		headlineSize = narrow ? 24 : 28;
		headlineLines = 2;
	}
	if (showsWeek) {
		headlineLines = 2;
	}
	// The short headline can be the eyebrow's own words ("New badge"): say the
	// full one then, so the widget never says the same thing twice.
	const shortWords =
		props.headlineShort === eyebrow ? props.headline : props.headlineShort;
	const headline = (
		<Text
			color={ink}
			maxLines={headlineLines}
			style={{
				fontSize: headlineSize,
				fontStyle: isQuote ? "italic" : "normal",
				fontWeight: isQuote ? "normal" : "bold",
			}}
		>
			{compact || narrow ? shortWords : props.headline}
		</Text>
	);
	// A quote's quiet line only names it, which the eyebrow already does.
	const detail =
		props.detail && !isQuote ? (
			<Text
				color={inkSoft}
				maxLines={showsWeek ? 1 : 2}
				style={{ fontSize: 13 }}
			>
				{props.detail}
			</Text>
		) : null;

	const card = [cornerRadius(24), background(base)];
	/** The whole widget: one tap target over the stacked layers. */
	const widget = (layers: ReactNode) => (
		<Button modifiers={[fillMaxSize(), openURL(props.url)]}>
			<Box modifiers={[fillMaxSize(), ...card]}>{layers}</Box>
		</Button>
	);

	if (compact) {
		return widget(
			<Box modifiers={[fillMaxSize()]}>
				{field}
				<Column
					modifiers={[fillMaxSize(), paddingAll(inset)]}
					verticalArrangement="center"
				>
					{headline}
					<Spacer modifiers={[height(6)]} />
					{pill(props.actionLabel, props.actionUrl)}
				</Column>
			</Box>
		);
	}

	if (showsWeek && week && widgetSize) {
		const panelInset = 10;
		const dayWidth = (widgetSize.width - 2 * inset - 2 * panelInset) / 7;
		// 28 dp where it fits, smaller at the narrowest large widths (a day
		// is 24 dp at 220 dp), always with a gap between neighbouring days.
		const dot = Math.min(28, dayWidth - 4);
		const dayLit = dark ? "#FFFFFFEB" : "#1D1830";
		const dayUnlit = dark ? "#FFFFFF24" : "#1D18301F";
		const panel =
			week.state === "open" ? (
				<Column
					modifiers={[
						fillMaxWidth(),
						cornerRadius(18),
						background(panelFill),
						padding(panelInset, 12, panelInset, 10),
					]}
				>
					<Row>
						{week.days.map((day, position) => (
							<Column
								horizontalAlignment="center"
								// biome-ignore lint/suspicious/noArrayIndexKey: the payload gives the days no ids or dates, and their initials repeat: each day is its place
								key={position}
								modifiers={[width(dayWidth)]}
							>
								<Box
									contentAlignment="center"
									modifiers={[
										size(dot, dot),
										cornerRadius(dot / 2),
										background(day.showedUp ? dayLit : dayUnlit),
									]}
								>
									{day.showedUp ? (
										<Text
											color={dark ? look.deep : "#FFFFFF"}
											maxLines={1}
											style={{ fontSize: 13, fontWeight: "bold" }}
										>
											✓
										</Text>
									) : null}
								</Box>
								<Spacer modifiers={[height(5)]} />
								<Text
									color={day.today ? ink : inkSoft}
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
					<Text color={inkSoft} maxLines={1} style={{ fontSize: 12 }}>
						{week.summary}
					</Text>
				</Column>
			) : (
				<Button modifiers={[fillMaxWidth(), openURL(week.url)]}>
					<Column
						modifiers={[
							fillMaxWidth(),
							cornerRadius(18),
							background(panelFill),
							paddingAll(12),
						]}
					>
						<Text
							color={ink}
							maxLines={1}
							style={{ fontSize: 13, fontWeight: "bold" }}
						>
							{`🔒 ${week.title}`}
						</Text>
						<Spacer modifiers={[height(2)]} />
						<Text color={inkSoft} maxLines={2} style={{ fontSize: 13 }}>
							{week.summary}
						</Text>
					</Column>
				</Button>
			);
		return widget(
			<Box modifiers={[fillMaxSize()]}>
				{field}
				{fluxIn("topEnd")}
				<Column modifiers={[fillMaxSize(), paddingAll(inset)]}>
					{eyebrowRow}
				</Column>
				<Column
					modifiers={[fillMaxSize(), paddingAll(inset)]}
					verticalArrangement="bottom"
				>
					{headline}
					{detail}
					<Spacer modifiers={[height(10)]} />
					{panel}
					<Spacer modifiers={[height(10)]} />
					{pill(props.actionLabel, props.actionUrl, true)}
				</Column>
			</Box>
		);
	}

	// Flux keeps the corner: the words stop short of it.
	const fluxRoom = withFlux ? fluxWidth * 0.8 : 0;

	if (narrow) {
		return widget(
			<Box modifiers={[fillMaxSize()]}>
				{field}
				{fluxIn("bottomEnd")}
				<Column modifiers={[fillMaxSize(), paddingAll(inset)]}>
					{eyebrowRow}
					<Spacer modifiers={[height(6)]} />
					{headline}
				</Column>
				<Column
					modifiers={[
						fillMaxSize(),
						padding(inset, inset, inset + fluxRoom, inset),
					]}
					verticalArrangement="bottom"
				>
					{withFlux
						? pill(`${props.actionLabel} ›`, props.actionUrl)
						: pill(props.actionLabel, props.actionUrl, true)}
				</Column>
			</Box>
		);
	}

	return widget(
		<Box modifiers={[fillMaxSize()]}>
			{field}
			{fluxIn("bottomEnd")}
			<Column modifiers={[fillMaxSize(), paddingAll(inset)]}>
				{eyebrowRow}
			</Column>
			<Column
				modifiers={[
					fillMaxSize(),
					padding(inset, inset, inset + fluxRoom, inset),
				]}
				verticalArrangement="bottom"
			>
				{headline}
				{detail}
				<Spacer modifiers={[height(10)]} />
				{pill(props.actionLabel, props.actionUrl)}
			</Column>
		</Box>
	);
}

export default createWidget(XOLACE_WIDGET_KIND, XolaceWidget, welcomePayload());
