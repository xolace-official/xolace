import {
	AccessoryWidgetBackground,
	Capsule,
	Circle,
	Gauge,
	HStack,
	Image,
	Label,
	Link,
	Rectangle,
	RoundedRectangle,
	Spacer,
	Text,
	VStack,
	ZStack,
} from "@expo/ui/swift-ui";
import {
	accessibilityElement,
	accessibilityHidden,
	accessibilityLabel,
	accessibilityValue,
	aspectRatio,
	clipShape,
	containerBackground,
	dynamicTypeSize,
	font,
	foregroundStyle,
	frame,
	gaugeStyle,
	layoutPriority,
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
import type { ReactNode } from "react";
import { type WidgetPayload, welcomePayload } from "./payload";
import type { XolaceWidgetConfiguration } from "./widget-configuration";
import { XOLACE_WIDGET_KIND } from "./widget-kind";

type SymbolName = NonNullable<Parameters<typeof Image>[0]["systemName"]>;

/**
 * The Xolace home-screen widget on iOS (SwiftUI through @expo/ui). This
 * function is turned into a string and runs in the widget's own runtime: it
 * can use only its props, the environment and @expo/ui, nothing it imports or
 * closes over.
 *
 * The home screen is frosted glass: a soft field of three glows in the
 * headline's colours (lavender for a check-in, ember for a letter, rose for
 * the evening streak, gold for a badge, frost for a showing-up fact, dusk for
 * a quote), and frosted pills and panels over it. No widget can see or blur
 * the wallpaper, so the glass frosts this field, not what is behind it. Over
 * the headline an eyebrow says what kind of thing it is, beside the streak.
 * Flux, the mascot, takes the corner the words leave, in a pose that fits the
 * headline, from the art the app copies to the App Group (`artDirectory`);
 * until it has, or where the pose wouldn't read (most small widgets), the
 * widget draws without Flux. The tinted and clear home screens drop the field
 * and draw Flux desaturated.
 *
 * Small: the short headline, and the whole widget opens the quick action
 * (small widgets can't hold links). Medium: the full headline, a quiet line,
 * and the quick action as its own link. Every headline but a fact or neutral
 * one is a sentence (a follow-up's may be the card's own words), so it draws
 * smaller, over more lines.
 *
 * The lock screen (#955): a frosted circle with the showing-up count under
 * its symbol, in a ring that closes once today counts; a frosted card with
 * that count as its title, the lock-screen headline under it and Flux beside
 * them (the whole widget opens the quick action); and an inline line beside
 * the date, with the count's symbol. iOS draws them in one tint (vibrant, or
 * the tinted and clear looks) and dims them on the always-on display, so they
 * use no palette colours: only the primary and secondary styles it maps
 * itself, and Flux in that tint. Their container background is clear because
 * iOS removes it there anyway; the frost is `AccessoryWidgetBackground`.
 * The circle, the card's title and the inline line carry the showing-up fact
 * whichever headline leads (`lockFactsFor` in `widget-headline.ts`); the
 * card's line is `lockHeadline`, never a follow-up's words or a badge's title,
 * since both can run past two lines.
 *
 * Pinned (#956, iOS 17+): a placed widget whose settings pin it to one thing
 * draws that thing's view from `props.pinned` over the headline fields, and
 * its chosen quick action opens on any tap. "Xolace chooses" (the default,
 * and every widget placed before pinning) finds no pinned view and draws the
 * headline as before. A small pinned widget also shows its quiet line (the
 * latest badge, or that today counts), since it can't follow Xolace's lead.
 *
 * Large, "your week" (#957): the medium's headline and quick action (or the
 * pinned view and its action, as on every size), over the last 7 days on a
 * frosted panel, each showed up or not, today last and ringed. A free user's
 * large widget is only the locked state: what the week is, that it's part of
 * Xolace+, and a tap anywhere opens the Plus screen; it ignores any pin.
 * Signed out (or a payload written before #957, which has no week) it draws
 * as the medium.
 */
function XolaceWidget(
	props: WidgetPayload,
	environment: WidgetEnvironment<XolaceWidgetConfiguration>
) {
	"use no memo";
	"widget";

	// Written by whichever app version last ran: a field added since may be missing.
	const stored: Partial<WidgetPayload> = props;
	// A widget placed before its settings existed comes without them.
	const configuration: Partial<XolaceWidgetConfiguration> | undefined =
		environment.configuration;
	const show = configuration?.show;
	const pin = show && show !== "xolace" ? stored.pinned?.[show] : undefined;
	const action = pin
		? // "vent" is the setting's default (widget-configuration.ts), repeated
			// here because this function can't import it.
			stored.quickActions?.[configuration?.quickAction ?? "vent"]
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

	const family = environment.widgetFamily;
	const isSmall = family === "systemSmall";
	const isQuote = view.kind === "quote";
	const isSentence = view.kind !== "fact" && view.kind !== "neutral";
	const clearBackground = containerBackground("#00000000", "widget");
	const secondary = foregroundStyle({
		style: "secondary",
		type: "hierarchical",
	});

	// "" until the app has copied the art; an old payload has no field at all.
	const artDirectory = stored.artDirectory ?? "";

	// ---- The lock screen (#955): one tint, so only the primary and secondary styles ----
	// A payload from before these fields has none: it draws without the symbol
	// and the ring, as a count-less widget would.
	const storedView: Partial<WidgetPayload> = view;
	const lockCountKind = storedView.lockCountKind ?? "";
	const lockTitle = storedView.lockTitle ?? "";
	const countSymbols = {
		days: "sun.max.fill",
		sparks: "sparkle",
		streak: "flame.fill",
	} as const;
	const kindSymbols = {
		achievement: "sparkles",
		fact: "sparkle",
		"follow-up": "bubble.left.fill",
		letter: "envelope.fill",
		neutral: "sparkle",
		quote: "quote.opening",
		"streak-at-risk": "flame.fill",
	} as const;
	const lockSymbol: SymbolName = lockCountKind
		? countSymbols[lockCountKind]
		: (kindSymbols[view.kind] ?? "sparkle");
	/**
	 * Flux as the lock screen draws him: in its one tint, from the App Group
	 * art. A fixed frame (the poses are about two thirds as wide as tall), so
	 * the words beside him can't squeeze him out.
	 */
	const lockFlux = (file: string, height: number) =>
		artDirectory ? (
			<Image
				modifiers={[
					resizable(),
					aspectRatio({ contentMode: "fit" }),
					frame({ height, width: Math.round(height * 0.66) }),
					widgetAccentedRenderingMode("accentedDesaturated"),
					accessibilityHidden(true),
				]}
				uiImage={`${artDirectory}${file}`}
			/>
		) : null;

	if (family === "accessoryInline") {
		return (
			<Label
				modifiers={[clearBackground, widgetURL(view.url)]}
				systemImage={lockSymbol}
				title={view.lockInline}
			/>
		);
	}

	if (family === "accessoryCircular") {
		// The number under its count's symbol. The streak and days showed up sit
		// in a ring that closes once today counts (open until then, never a
		// loss); sparks have no day to close, so they go without one.
		const count = (
			<VStack spacing={0}>
				<Image size={12} systemName={lockSymbol} />
				<Text
					modifiers={[
						font({ design: "rounded", size: 20, weight: "bold" }),
						lineLimit(1),
						minimumScaleFactor(0.5),
						padding({ horizontal: 3 }),
					]}
				>
					{view.lockCount}
				</Text>
			</VStack>
		);
		let content: ReactNode = (
			<Text
				modifiers={[
					font({ design: "rounded", textStyle: "caption", weight: "bold" }),
					lineLimit(1),
					minimumScaleFactor(0.6),
					padding({ horizontal: 4 }),
				]}
			>
				Xolace
			</Text>
		);
		if (view.lockCount && lockCountKind === "sparks") {
			content = count;
		} else if (view.lockCount) {
			// The widget runtime drops a gauge's value label, so the count sits
			// over a label-less ring instead.
			content = (
				<ZStack>
					<Gauge
						modifiers={[gaugeStyle("circularCapacity")]}
						value={props.todayCounts ? 1 : 0}
					/>
					{count}
				</ZStack>
			);
		} else if (artDirectory) {
			// Before a first day, and signed out: Flux waving hello.
			content = lockFlux("flux-wave.png", 46);
		}
		// VoiceOver hears the ring close too (WIDGET_COPY.detail.showedUp, inline
		// because this function can't import it). Nothing is added while it's
		// open, so it never reads as a loss.
		const ringClosed =
			Boolean(view.lockCount) &&
			lockCountKind !== "sparks" &&
			Boolean(props.todayCounts);
		return (
			<ZStack
				modifiers={[
					clearBackground,
					dynamicTypeSize({ max: "xxLarge" }),
					accessibilityElement("ignore"),
					accessibilityLabel(view.lockInline),
					accessibilityValue(ringClosed ? "You showed up today." : ""),
					widgetURL(view.url),
				]}
			>
				<AccessoryWidgetBackground />
				{content}
			</ZStack>
		);
	}

	if (family === "accessoryRectangular") {
		// A frosted card: the showing-up fact as its title ("Day 6"), the
		// headline under it, and Flux beside them in a pose that fits. Before a
		// first day (and signed out) the eyebrow is the title. With the fact
		// leading, the fact's own headline would only repeat it, so its quiet
		// line ("You showed up today.") or eyebrow ("Your streak") says what
		// the number is instead.
		const title = lockTitle || view.eyebrow || "Xolace";
		const line =
			lockTitle && view.kind === "fact"
				? view.detail || view.eyebrow
				: view.lockHeadline;
		const poses = {
			achievement: "flux-hearts.png",
			fact: "flux-stones.png",
			"follow-up": "flux-wave.png",
			letter: "flux-note.png",
			neutral: "flux-wave.png",
			quote: "",
			"streak-at-risk": "flux-fire.png",
		} as const;
		let pose: string = poses[view.kind] ?? "";
		if (view.kind === "fact" && lockCountKind === "streak") {
			pose = "flux-fire.png";
		} else if (view.kind === "fact" && lockCountKind === "sparks") {
			pose = "flux-hearts.png";
		}
		// A quote's words take the whole width, in serif.
		const isLockQuote = view.kind === "quote";
		return (
			<ZStack
				modifiers={[
					clearBackground,
					dynamicTypeSize({ max: "xxLarge" }),
					widgetURL(view.url),
				]}
			>
				{/* iOS draws the rectangle's frost square-cornered: round it like a card. */}
				<AccessoryWidgetBackground
					modifiers={[clipShape("roundedRectangle", 16)]}
				/>
				<HStack
					modifiers={[padding({ bottom: 5, leading: 10, top: 5, trailing: 4 })]}
					spacing={2}
				>
					<VStack
						alignment="leading"
						modifiers={[
							frame({ alignment: "leading", maxWidth: 10_000 }),
							layoutPriority(1),
						]}
						spacing={1}
					>
						<HStack spacing={4}>
							<Image size={13} systemName={lockSymbol} />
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
								{title}
							</Text>
						</HStack>
						<Text
							modifiers={[
								font(
									isLockQuote
										? { design: "serif", textStyle: "footnote" }
										: { textStyle: "footnote", weight: "semibold" }
								),
								...(isLockQuote ? [] : [secondary]),
								lineLimit(2),
								minimumScaleFactor(0.8),
							]}
						>
							{line}
						</Text>
					</VStack>
					{pose ? lockFlux(pose, 58) : null}
				</HStack>
			</ZStack>
		);
	}

	// ---- The home screen: frosted glass over a soft field of the headline's colour ----
	const dark = environment.colorScheme === "dark";
	// The tinted and clear home screens (iOS 18+) swap the background for their
	// own and draw the rest in one tint: no colour field there, only the words,
	// the glass shapes and Flux (desaturated).
	const fullColor =
		!environment.widgetRenderingMode ||
		environment.widgetRenderingMode === "fullColor";
	// Each headline's colours: three glows over a dark or light base. Inline
	// because this function can't import constants.
	const tones = {
		dusk: {
			dark: ["#6b4ee6", "#ec7a66", "#2d5fa8"],
			deep: "#1c1638",
			light: ["#cdbdff", "#ffc7b3", "#bcd6ff"],
		},
		ember: {
			dark: ["#f5934f", "#f5b04f", "#a8456b"],
			deep: "#3a1d0e",
			light: ["#ffc08a", "#ffd9a0", "#f7a6c1"],
		},
		frost: {
			dark: ["#3f7cc4", "#7fb0e8", "#6b4ee6"],
			deep: "#0e2a40",
			light: ["#a9d0ff", "#c8b8ff", "#b5f0e0"],
		},
		gold: {
			dark: ["#e8b93c", "#f5d27a", "#5cc9a7"],
			deep: "#33290a",
			light: ["#ffe08a", "#ffd0a8", "#b6ecd8"],
		},
		lavender: {
			dark: ["#8f6dff", "#c9a8ff", "#4b3bb8"],
			deep: "#231a4d",
			light: ["#b9a4ff", "#ffc9e6", "#9cc6ff"],
		},
		rose: {
			dark: ["#ec7a66", "#f5b04f", "#7a3d9c"],
			deep: "#3d1420",
			light: ["#ffb3a3", "#ffd59a", "#d7b8ff"],
		},
	} as const;
	// Per headline: its colours, its eyebrow's symbol, its quick action's
	// symbol, and the pose of Flux in its empty corner (`widget-art.ts` copies
	// these files; `small` when the pose still reads on a small widget).
	const looks = {
		achievement: {
			action: "sparkles",
			art: { file: "flux-hearts.png", small: true },
			symbol: "sparkles",
			tone: tones.gold,
		},
		fact: {
			action: "wind",
			art: { file: "flux-stones.png", small: true },
			symbol: "flame.fill",
			tone: tones.frost,
		},
		"follow-up": {
			action: "bubble.left.fill",
			art: { file: "flux-wave.png", small: false },
			symbol: "bubble.left.fill",
			tone: tones.lavender,
		},
		letter: {
			action: "envelope.open.fill",
			art: { file: "flux-note.png", small: false },
			symbol: "envelope.fill",
			tone: tones.ember,
		},
		neutral: {
			action: "arrow.up.right",
			art: null,
			symbol: "sparkle",
			tone: tones.lavender,
		},
		quote: {
			action: "wind",
			art: { file: "flux-whisper.png", small: false },
			symbol: "quote.opening",
			tone: tones.dusk,
		},
		"streak-at-risk": {
			action: "leaf.fill",
			art: { file: "flux-fire.png", small: false },
			symbol: "flame.fill",
			tone: tones.rose,
		},
	} as const;
	// A pinned widget's quick action is the one its settings name.
	const pinnedActionSymbols = {
		checkIn: "bubble.left.fill",
		sit: "leaf.fill",
		talk: "waveform",
		vent: "wind",
	} as const;
	const look = looks[view.kind] ?? looks.neutral;
	const actionSymbol = pin
		? pinnedActionSymbols[configuration?.quickAction ?? "vent"]
		: look.action;
	const [glowA, glowB, glowC] = dark ? look.tone.dark : look.tone.light;
	const ink = dark ? "#FFFFFF" : "#1D1830";
	const inkSoft = dark ? "#FFFFFFB8" : "#1D1830B3";
	const glassFill = dark ? "#FFFFFF29" : "#FFFFFF8C";
	const glassEdge = dark ? "#FFFFFF4D" : "#FFFFFFF2";
	const panelFill = dark ? "#FFFFFF1A" : "#FFFFFF6B";
	const panelEdge = dark ? "#FFFFFF38" : "#FFFFFFE6";
	const glassShadow = dark ? "#0000002E" : "#3C285A1F";

	const isMedium = family === "systemMedium";
	const { art } = look;
	const lockedLarge =
		family === "systemLarge" && stored.week?.state === "locked";
	const withFlux =
		art !== null &&
		artDirectory !== "" &&
		(!isSmall || art.small) &&
		!lockedLarge;
	// The locked large widget pitches Xolace+, not the headline: its eyebrow
	// names Xolace, never the headline's kind.
	const eyebrow = lockedLarge ? "Xolace" : view.eyebrow || "Xolace";
	const eyebrowSymbol: SymbolName = lockedLarge ? "sparkles" : look.symbol;
	const streak = stored.streak ?? "";

	const margins = environment.widgetContentMargins ?? {
		bottom: 16,
		leading: 16,
		top: 16,
		trailing: 16,
	};
	/** A soft round glow of one colour, fading out from `center` (0–1 of the widget). */
	const glow = (
		color: string,
		center: { x: number; y: number },
		radius: number
	) => (
		<Rectangle
			modifiers={[
				foregroundStyle({
					center,
					colors: [color, `${color}00`],
					endRadius: radius,
					startRadius: 0,
					type: "radialGradient",
				}),
			]}
		/>
	);
	// The prototype's field: three glows near the corners, each small enough
	// that its colour stays its own where they meet (wide ones mix to mud).
	let fieldRadius = 180;
	if (isSmall) {
		fieldRadius = 110;
	} else if (family === "systemLarge") {
		fieldRadius = 230;
	}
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
			{glow(glowA, { x: 0.15, y: 0.18 }, fieldRadius)}
			{glow(glowB, { x: 0.95, y: 0.24 }, fieldRadius)}
			{glow(glowC, { x: 0.58, y: 0.98 }, fieldRadius)}
		</ZStack>
	) : null;
	const containerFor = containerBackground(
		dark ? "#171226" : "#EFE9F8",
		"widget"
	);

	/** A frosted capsule behind `content`, sized to it. */
	const glassCapsule = (content: ReactNode, edge = 1) => (
		<ZStack>
			<Capsule
				modifiers={[
					foregroundStyle(glassFill),
					strokeBorder({
						content: glassEdge,
						shape: "capsule",
						style: { lineWidth: edge },
					}),
					shadow({ color: glassShadow, radius: 9, y: 6 }),
				]}
			/>
			<ZStack modifiers={[layoutPriority(1)]}>{content}</ZStack>
		</ZStack>
	);

	const eyebrowRow = (
		<HStack spacing={6}>
			<Image color={ink} size={12} systemName={eyebrowSymbol} />
			<Text
				modifiers={[
					font({ textStyle: "caption", weight: "medium" }),
					foregroundStyle(inkSoft),
					lineLimit(1),
				]}
			>
				{eyebrow}
			</Text>
			{!(isSmall || lockedLarge) && streak && view.kind !== "fact"
				? glassCapsule(
						<HStack
							modifiers={[padding({ horizontal: 7, vertical: 2 })]}
							spacing={3}
						>
							<Image color={ink} size={9} systemName="flame.fill" />
							<Text
								modifiers={[
									font({ textStyle: "caption2", weight: "semibold" }),
									foregroundStyle(ink),
									lineLimit(1),
								]}
							>
								{streak}
							</Text>
						</HStack>,
						0.5
					)
				: null}
		</HStack>
	);

	// The headline: a fact large and short, a quote in serif, any other
	// sentence in between. Text styles keep Dynamic Type working.
	let headlineFont: Parameters<typeof font>[0] = {
		textStyle: isSmall ? "title3" : "title2",
		weight: isSmall ? "bold" : "semibold",
	};
	let headlineLines = isSmall || withFlux ? 3 : 2;
	let headlineScale = 0.7;
	if (isQuote) {
		headlineFont = {
			design: "serif",
			textStyle: isSmall || withFlux ? "subheadline" : "headline",
			weight: "medium",
		};
		headlineLines = isSmall ? 5 : 4;
	} else if (!isSentence) {
		headlineFont = { textStyle: "largeTitle", weight: "bold" };
		headlineLines = 2;
		headlineScale = 0.5;
	}
	const headline = (
		<Text
			modifiers={[
				font(headlineFont),
				foregroundStyle(ink),
				lineLimit(headlineLines),
				minimumScaleFactor(headlineScale),
			]}
		>
			{isSmall ? view.headlineShort : view.headline}
		</Text>
	);
	// A quote's quiet line only names it, which the eyebrow already does.
	const detail =
		view.detail && !isQuote ? (
			<Text
				modifiers={[
					font({ textStyle: "footnote" }),
					foregroundStyle(inkSoft),
					lineLimit(2),
					minimumScaleFactor(0.8),
				]}
			>
				{view.detail}
			</Text>
		) : null;

	/**
	 * The quick action as a frosted pill; `wide` fills the row. A small
	 * widget's pill is tighter, so "Sit for a minute" fits whole.
	 */
	const pillFor = (label: string, symbol: SymbolName, wide = false) =>
		glassCapsule(
			<HStack
				modifiers={[
					padding({ horizontal: isSmall ? 10 : 16, vertical: 8 }),
					...(wide ? [frame({ maxWidth: 10_000 })] : []),
				]}
				spacing={isSmall ? 4 : 6}
			>
				<Image color={ink} size={isSmall ? 10 : 12} systemName={symbol} />
				<Text
					modifiers={[
						font({
							textStyle: isSmall ? "footnote" : "subheadline",
							weight: "semibold",
						}),
						foregroundStyle(ink),
						lineLimit(1),
						minimumScaleFactor(0.7),
					]}
				>
					{label}
				</Text>
			</HStack>
		);

	/**
	 * Flux in the corner the words leave, a soft light behind it. The light
	 * sits in a zero-size frame so it takes no room: the stack is Flux's own
	 * size, and Flux (not its wider glow) is what meets the corner.
	 */
	const fluxFor = (height: number, glowSize: number) =>
		art && withFlux ? (
			<ZStack modifiers={[accessibilityHidden(true)]}>
				<Circle
					modifiers={[
						foregroundStyle({
							center: { x: 0.5, y: 0.5 },
							colors: [dark ? "#FFFFFF57" : "#FFFFFFE6", "#FFFFFF00"],
							endRadius: glowSize / 2,
							startRadius: 0,
							type: "radialGradient",
						}),
						frame({ height: glowSize, width: glowSize }),
						frame({ height: 0, width: 0 }),
					]}
				/>
				<Image
					modifiers={[
						resizable(),
						aspectRatio({ contentMode: "fit" }),
						frame({ height }),
						shadow({ color: "#0A041E47", radius: 7, y: 5 }),
						widgetAccentedRenderingMode("accentedDesaturated"),
					]}
					uiImage={`${artDirectory}${art.file}`}
				/>
			</ZStack>
		) : null;
	/**
	 * Flux pinned to a corner without taking any room: a frame exactly the
	 * widget's size (the zero minimums stop Flux's glow from growing it), with
	 * Flux drawn past its edges as it likes.
	 */
	const fluxCorner = (
		alignment: "bottomTrailing" | "topTrailing",
		height: number,
		glowSize: number,
		place: { x: number; y: number }
	) =>
		withFlux ? (
			<ZStack
				alignment={alignment}
				modifiers={[
					frame({
						alignment,
						maxHeight: 10_000,
						maxWidth: 10_000,
						minHeight: 0,
						minWidth: 0,
					}),
					offset(place),
				]}
			>
				{fluxFor(height, glowSize)}
			</ZStack>
		) : null;

	const widgetFrame = frame({
		alignment: "topLeading",
		maxHeight: 10_000,
		maxWidth: 10_000,
	});
	// Past `accessibility1` a small widget can't fit its headline, so text stops
	// growing there: at AX5 it looks the same as at AX1.
	const textSize = dynamicTypeSize({ max: "accessibility1" });

	if (family === "systemLarge") {
		const { week } = stored;
		if (week?.state === "locked") {
			return (
				<ZStack
					alignment="topLeading"
					modifiers={[containerFor, textSize, widgetURL(week.url)]}
				>
					{field}
					<VStack alignment="leading" modifiers={[widgetFrame]} spacing={8}>
						{eyebrowRow}
						<Spacer minLength={0} />
						<Image color={ink} size={22} systemName="lock.fill" />
						<Text
							modifiers={[
								font({ textStyle: "title2", weight: "bold" }),
								foregroundStyle(ink),
								lineLimit(1),
							]}
						>
							{week.title}
						</Text>
						<Text
							modifiers={[
								font({ textStyle: "body" }),
								foregroundStyle(inkSoft),
								lineLimit(4),
								minimumScaleFactor(0.8),
							]}
						>
							{week.summary}
						</Text>
						<Spacer minLength={0} />
						{pillFor(week.actionLabel, "sparkles", true)}
					</VStack>
				</ZStack>
			);
		}
		const weekPanel =
			week?.state === "open" ? (
				<ZStack>
					<RoundedRectangle
						cornerRadius={18}
						modifiers={[
							foregroundStyle(panelFill),
							strokeBorder({
								content: panelEdge,
								cornerRadius: 18,
								shape: "roundedRectangle",
								style: { lineWidth: 1 },
							}),
						]}
					/>
					<VStack
						modifiers={[
							layoutPriority(1),
							padding({ bottom: 10, horizontal: 10, top: 12 }),
							accessibilityElement("ignore"),
							accessibilityLabel(week.spoken),
						]}
						spacing={9}
					>
						<HStack spacing={0}>
							{week.days.map((day, position) => (
								<VStack
									// biome-ignore lint/suspicious/noArrayIndexKey: the payload gives the days no ids or dates, and their initials repeat: each day is its place
									key={position}
									modifiers={[frame({ maxWidth: 10_000 })]}
									spacing={6}
								>
									<ZStack modifiers={[frame({ height: 36, width: 36 })]}>
										{day.today ? (
											// Today: a ring around the day, a little apart from it.
											<Circle
												modifiers={[
													foregroundStyle("#00000000"),
													strokeBorder({
														content: ink,
														shape: "circle",
														style: { lineWidth: 2 },
													}),
												]}
											/>
										) : null}
										<ZStack modifiers={[frame({ height: 28, width: 28 })]}>
											{day.showedUp ? (
												<Circle
													modifiers={[
														foregroundStyle(dark ? "#FFFFFFEB" : "#1D1830"),
														shadow({
															color: dark ? glowA : "#3C285A40",
															radius: dark ? 7 : 4,
															y: dark ? 0 : 3,
														}),
													]}
												/>
											) : (
												// A dashed ring: a clear circle with a circular border.
												<Circle
													modifiers={[
														foregroundStyle("#00000000"),
														strokeBorder({
															content: dark ? "#FFFFFF59" : "#1D183040",
															shape: "circle",
															style: { dash: [3, 3], lineWidth: 1.5 },
														}),
													]}
												/>
											)}
											{day.showedUp ? (
												<Image
													color={dark ? look.tone.deep : "#FFFFFF"}
													size={12}
													systemName="checkmark"
												/>
											) : null}
										</ZStack>
									</ZStack>
									<Text
										modifiers={[
											font({
												textStyle: "caption2",
												weight: day.today ? "bold" : "medium",
											}),
											foregroundStyle(day.today ? ink : inkSoft),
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
								font({ textStyle: "caption" }),
								foregroundStyle(inkSoft),
								lineLimit(1),
								minimumScaleFactor(0.8),
							]}
						>
							{week.summary}
						</Text>
					</VStack>
				</ZStack>
			) : null;
		return (
			<ZStack
				alignment="topLeading"
				modifiers={[containerFor, textSize, widgetURL(view.url)]}
			>
				{field}
				{/* Flux stands on the week panel's top edge, in the corner. */}
				{fluxCorner("topTrailing", 112, 160, { x: 6, y: 6 })}
				<VStack alignment="leading" modifiers={[widgetFrame]} spacing={10}>
					{eyebrowRow}
					<Spacer minLength={0} />
					<VStack
						alignment="leading"
						modifiers={[
							frame({
								alignment: "leading",
								maxWidth: withFlux ? 190 : 10_000,
							}),
						]}
						spacing={4}
					>
						{headline}
						{detail}
					</VStack>
					{weekPanel}
					<Link destination={view.actionUrl}>
						{pillFor(view.actionLabel, actionSymbol, true)}
					</Link>
				</VStack>
			</ZStack>
		);
	}

	if (isSmall) {
		// A small widget is one tap (it can't hold a link): its action is a
		// quiet label beside Flux, or a pill when Flux sits this one out.
		const goLabel = glassCapsule(
			<HStack
				modifiers={[padding({ horizontal: 10, vertical: 5 })]}
				spacing={3}
			>
				<Text
					modifiers={[
						font({ textStyle: "caption", weight: "semibold" }),
						foregroundStyle(ink),
						lineLimit(1),
					]}
				>
					{view.actionLabel}
				</Text>
				<Image color={ink} size={9} systemName="chevron.right" />
			</HStack>
		);
		// The short headline can be the eyebrow's own words ("New badge"): say
		// the full one then, so the widget never says the same thing twice.
		const smallWords =
			view.headlineShort === eyebrow ? view.headline : view.headlineShort;
		return (
			<ZStack
				alignment="topLeading"
				modifiers={[containerFor, textSize, widgetURL(view.actionUrl)]}
			>
				{field}
				{fluxCorner("bottomTrailing", 80, 116, { x: 10, y: 12 })}
				<VStack alignment="leading" modifiers={[widgetFrame]} spacing={4}>
					{eyebrowRow}
					{/* With Flux in the corner the words sit up top, clear of it. */}
					{withFlux ? null : <Spacer minLength={0} />}
					<Text
						modifiers={[
							font(headlineFont),
							foregroundStyle(ink),
							lineLimit(withFlux ? 2 : headlineLines),
							minimumScaleFactor(headlineScale),
							padding({ top: withFlux ? 6 : 0 }),
						]}
					>
						{smallWords}
					</Text>
					{pin && !isQuote && view.detail && !withFlux ? (
						<Text
							modifiers={[
								font({ textStyle: "caption" }),
								foregroundStyle(inkSoft),
								lineLimit(1),
								minimumScaleFactor(0.8),
							]}
						>
							{view.detail}
						</Text>
					) : null}
					<Spacer minLength={0} />
					{withFlux ? goLabel : pillFor(view.actionLabel, actionSymbol, true)}
				</VStack>
			</ZStack>
		);
	}

	if (isMedium && withFlux) {
		return (
			<ZStack
				alignment="topLeading"
				modifiers={[containerFor, textSize, widgetURL(view.url)]}
			>
				{field}
				{fluxCorner("bottomTrailing", 140, 196, { x: 8, y: 14 })}
				<VStack
					alignment="leading"
					modifiers={[
						frame({
							alignment: "topLeading",
							maxHeight: 10_000,
							maxWidth: 170,
						}),
					]}
					spacing={4}
				>
					{eyebrowRow}
					<Spacer minLength={0} />
					{headline}
					{detail}
					<Link destination={view.actionUrl} modifiers={[padding({ top: 6 })]}>
						{pillFor(view.actionLabel, actionSymbol)}
					</Link>
				</VStack>
			</ZStack>
		);
	}

	return (
		<ZStack
			alignment="topLeading"
			modifiers={[containerFor, textSize, widgetURL(view.url)]}
		>
			{field}
			<VStack alignment="leading" modifiers={[widgetFrame]} spacing={4}>
				{eyebrowRow}
				<Spacer minLength={0} />
				<HStack alignment="bottom" spacing={12}>
					<VStack alignment="leading" spacing={4}>
						{headline}
						{detail}
					</VStack>
					<Spacer minLength={0} />
					<Link destination={view.actionUrl}>
						{pillFor(view.actionLabel, actionSymbol)}
					</Link>
				</HStack>
			</VStack>
		</ZStack>
	);
}

export default createWidget<WidgetPayload, XolaceWidgetConfiguration>(
	XOLACE_WIDGET_KIND,
	XolaceWidget,
	welcomePayload()
);
