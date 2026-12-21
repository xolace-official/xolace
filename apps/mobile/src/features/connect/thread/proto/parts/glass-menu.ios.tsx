// PROTOTYPE (throwaway, #1271). D's long-press pieces in SwiftUI Liquid Glass, after the
// Messages recording: a glass capsule of tapbacks with a separate glass "+" beside it,
// and the actions in a glass panel with an SF Symbol per row. "+" swaps the actions for
// a glass emoji grid, the way Messages swaps its menu for the emoji keyboard (SwiftUI
// can't open the emoji keyboard itself). iOS < 26 falls back to the RN pieces.
import {
	Button,
	Divider,
	GlassEffectContainer,
	HStack,
	Image,
	ScrollView,
	Spacer,
	Text,
	VStack,
} from "@expo/ui/swift-ui";
import {
	Animation,
	accessibilityLabel,
	animation,
	background,
	buttonStyle,
	clipShape,
	contentShape,
	disabled,
	fixedSize,
	font,
	foregroundStyle,
	frame,
	glassEffect,
	opacity,
	padding,
	scaleEffect,
	shapes,
} from "@expo/ui/swift-ui/modifiers";
import { ThemedHost } from "@/components/shared/themed-host";
import { useThemeFaces } from "@/design/fonts";
import { useTokenColor } from "@/lib/use-token-color";
import { REACTIONS } from "../proto-context";
import type { MenuItem } from "../proto-model";
import { HAS_GLASS } from "./glass";
import {
	GlassActions as RnActions,
	GlassEmojiGrid as RnGrid,
	GlassStrip as RnStrip,
} from "./glass-menu-rn";
import {
	ACTION_SYMBOL,
	type GridProps,
	MORE_EMOJI,
	type PanelProps,
	type StripProps,
	type Surface,
} from "./glass-menu-shared";

// Messages swells the tapback under the finger.
const SWELL = Animation.spring({ duration: 0.22 });

/** #1284: D's glass, or on iOS < 26 (D2) the system material Messages used before it. */
function skin(
	surface: Surface | undefined,
	shape: "capsule" | "panel" | "circle",
	interactive = false
) {
	if (surface === "material") {
		const s =
			shape === "panel"
				? shapes.roundedRectangle({ cornerRadius: 24 })
				: shape === "circle"
					? shapes.circle()
					: shapes.capsule();
		return background({ material: "regular", type: "material" }, s);
	}
	return shape === "panel"
		? glassEffect({
				cornerRadius: 24,
				glass: { variant: "regular" },
				shape: "roundedRectangle",
			})
		: glassEffect({
				glass: { interactive, variant: "regular" },
				shape: shape === "circle" ? "circle" : "capsule",
			});
}

/** GlassEffectContainer only where there's glass. */
function Container({
	surface,
	children,
}: {
	surface: Surface | undefined;
	children: React.ReactElement;
}) {
	if (surface === "material") {
		return children;
	}
	return <GlassEffectContainer spacing={8}>{children}</GlassEffectContainer>;
}

export function GlassStrip(props: StripProps) {
	const accent = useTokenColor("accent");
	const fg = useTokenColor("foreground");
	if (!HAS_GLASS && props.surface !== "material") {
		return <RnStrip {...props} />;
	}
	const { m, onReact, onMore, disabled: off, hover, surface } = props;
	return (
		<ThemedHost matchContents>
			<Container surface={surface}>
				<HStack modifiers={[opacity(off ? 0.45 : 1)]} spacing={8}>
					<HStack
						modifiers={[
							padding({ horizontal: 6, vertical: 4 }),
							skin(surface, "capsule", true),
						]}
						spacing={0}
					>
						{REACTIONS.map((e, i) => {
							const on = m.reactions?.some((r) => r.mine && r.emoji === e);
							const lit = hover === i;
							return (
								<Button
									key={e}
									modifiers={[buttonStyle("borderless"), disabled(off)]}
									onPress={() => onReact(e)}
								>
									<Text
										modifiers={[
											font({ size: 27 }),
											padding({ all: 6 }),
											background(on ? `${accent}40` : "clear", shapes.circle()),
											scaleEffect(lit ? 1.45 : 1),
											animation(SWELL, lit),
										]}
									>
										{e}
									</Text>
								</Button>
							);
						})}
					</HStack>
					<Button
						modifiers={[
							...(surface === "material"
								? [
										buttonStyle("borderless"),
										padding({ horizontal: 8 }),
										skin(surface, "circle"),
									]
								: [buttonStyle("glass")]),
							clipShape("circle"),
							disabled(off),
							accessibilityLabel("More reactions"),
							scaleEffect(hover === REACTIONS.length ? 1.2 : 1),
							animation(SWELL, hover === REACTIONS.length),
						]}
						onPress={onMore}
					>
						<Image
							color={fg}
							modifiers={[padding({ vertical: 8 })]}
							size={17}
							systemName="face.smiling"
						/>
					</Button>
				</HStack>
			</Container>
		</ThemedHost>
	);
}

function Row({
	item,
	lit,
	off,
	onPress,
}: {
	item: MenuItem;
	lit: boolean;
	off: boolean;
	onPress: () => void;
}) {
	const fg = useTokenColor("foreground");
	const danger = useTokenColor("danger-ink");
	const muted = useTokenColor("muted");
	const faces = useThemeFaces();
	const color = item.danger ? danger : fg;
	return (
		<Button
			modifiers={[buttonStyle("borderless"), disabled(off)]}
			onPress={onPress}
		>
			<HStack
				modifiers={[
					padding({ horizontal: 18, vertical: 11 }),
					frame({ maxWidth: 10_000 }),
					contentShape(shapes.rectangle()),
					opacity(off ? 0.45 : 1),
					background(
						lit ? `${fg}1F` : "clear",
						shapes.roundedRectangle({ cornerRadius: 14 })
					),
					padding({ horizontal: 6 }),
				]}
				spacing={14}
			>
				<Image
					color={color}
					size={17}
					systemName={ACTION_SYMBOL[item.action]}
				/>
				<VStack alignment="leading" spacing={1}>
					<Text
						modifiers={[
							font({ family: faces.normal, size: 17 }),
							foregroundStyle(color),
							fixedSize({ horizontal: true, vertical: false }),
						]}
					>
						{item.label}
					</Text>
					{off ? (
						<Text
							modifiers={[
								font({ family: faces.normal, size: 12 }),
								foregroundStyle(muted),
							]}
						>
							Needs a connection
						</Text>
					) : null}
				</VStack>
				<Spacer />
			</HStack>
		</Button>
	);
}

export function GlassActions(props: PanelProps) {
	if (!HAS_GLASS && props.surface !== "material") {
		return <RnActions {...props} />;
	}
	const { items, offline, onRun, hover, surface } = props;
	return (
		<ThemedHost matchContents>
			<VStack
				modifiers={[
					padding({ vertical: 6 }),
					frame({ width: 250 }),
					skin(surface, "panel"),
				]}
				spacing={0}
			>
				{items.map((it, i) => (
					<VStack key={it.action} spacing={0}>
						{/* Messages splits its menu into groups; ours sets the risky ones apart. */}
						{it.danger && i > 0 && !items[i - 1].danger ? (
							<Divider modifiers={[padding({ vertical: 6 })]} />
						) : null}
						<Row
							item={it}
							lit={hover === i}
							off={Boolean(it.needsConnection && offline)}
							onPress={() => onRun(it)}
						/>
					</VStack>
				))}
			</VStack>
		</ThemedHost>
	);
}

export function GlassEmojiGrid(props: GridProps) {
	if (!HAS_GLASS && props.surface !== "material") {
		return <RnGrid {...props} />;
	}
	const rows: string[][] = [];
	for (let i = 0; i < MORE_EMOJI.length; i += 7) {
		rows.push(MORE_EMOJI.slice(i, i + 7));
	}
	return (
		<ThemedHost matchContents>
			<ScrollView
				modifiers={[
					frame({ height: 230, width: 300 }),
					skin(props.surface, "panel"),
				]}
			>
				<VStack modifiers={[padding({ all: 10 })]} spacing={4}>
					{rows.map((row) => (
						<HStack key={row.join("")} spacing={4}>
							{row.map((e) => (
								<Button
									key={e}
									modifiers={[buttonStyle("borderless")]}
									onPress={() => props.onPick(e)}
								>
									<Text modifiers={[font({ size: 28 }), padding({ all: 3 })]}>
										{e}
									</Text>
								</Button>
							))}
						</HStack>
					))}
				</VStack>
			</ScrollView>
		</ThemedHost>
	);
}
