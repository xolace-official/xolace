// PROTOTYPE (throwaway, #1271). The iOS composer in SwiftUI, after Inkigo's
// InputControls.ios.tsx: real Liquid Glass, not a React Native view under a GlassView.
// - Buttons are SwiftUI `.glass` / `.glassProminent`: they swell and shimmer under the
//   finger like iMessage's, which a Pressable over glass can't do.
// - The field is a SwiftUI TextField inside `.glassEffect(.regular.interactive())`, so a
//   touch or long-press makes the capsule react, and the native loupe and edit menu
//   (Text Effects, AutoFill) come with it.
// - One GlassEffectContainer, so pieces that come close merge like the system's.
// The field owns its text (useNativeState); JS hears every change for the draft, and
// fills from menus go in through `field` (proto-thread-screen.tsx).
import {
	Button,
	GlassEffectContainer,
	HStack,
	Image,
	TextField,
	useNativeState,
} from "@expo/ui/swift-ui";
import {
	buttonStyle,
	clipShape,
	controlSize,
	disabled,
	fixedSize,
	font,
	glassEffect,
	lineLimit,
	padding,
	tint,
} from "@expo/ui/swift-ui/modifiers";
import { ThemedHost } from "@/components/shared/themed-host";
import { useTokenColor } from "@/lib/use-token-color";
import { useProto } from "../proto-context";
import { COUNTERPART } from "../proto-fixtures";
import { composerOf } from "../use-proto-thread";
import { ComposerRow as RnRow } from "./composer-row-rn";
import { HAS_GLASS } from "./glass";

const noop = () => undefined;

export function ComposerRow({
	canSend,
	onSend,
}: {
	canSend: boolean;
	onSend: () => void;
}) {
	if (!HAS_GLASS) {
		return <RnRow canSend={canSend} onSend={onSend} />;
	}
	return <GlassRow canSend={canSend} onSend={onSend} />;
}

function GlassRow({
	canSend,
	onSend,
}: {
	canSend: boolean;
	onSend: () => void;
}) {
	const ctx = useProto();
	const { field, thread } = ctx;
	const variant = composerOf(ctx.variant);
	const fg = useTokenColor("foreground");
	const muted = useTokenColor("muted");
	const accent = useTokenColor("accent");
	const onAccent = useTokenColor("accent-foreground");
	// Seeded once from the draft, so switching variants keeps what was typed.
	const text = useNativeState(thread.state.draft);

	const input = (
		<TextField
			axis="vertical"
			modifiers={[
				padding({ horizontal: variant === "calm" ? 4 : 14, vertical: 11 }),
				font({ size: 17 }),
				lineLimit(6),
				fixedSize({ horizontal: false, vertical: true }),
			]}
			onTextChange={thread.actions.setDraft}
			placeholder={
				variant === "calm" ? `Write to ${COUNTERPART.name}…` : "Message"
			}
			ref={field}
			text={text}
		/>
	);
	const capsule = glassEffect({
		cornerRadius: 22,
		glass: { interactive: true, variant: "regular" },
		shape: "roundedRectangle",
	});
	const plus = (
		<Button
			modifiers={[buttonStyle("glass"), clipShape("circle")]}
			onPress={noop}
		>
			<Image
				color={fg}
				modifiers={[padding({ vertical: 6 })]}
				size={20}
				systemName="plus"
			/>
		</Button>
	);
	const send = (size: number, symbol: "arrow.up" | "paperplane.fill") => (
		<Button
			modifiers={[
				buttonStyle("glassProminent"),
				tint(canSend ? accent : muted),
				clipShape("circle"),
				disabled(!canSend),
			]}
			onPress={onSend}
		>
			<Image
				color={canSend ? onAccent : fg}
				modifiers={[padding({ horizontal: 1, vertical: size })]}
				size={16}
				systemName={symbol}
			/>
		</Button>
	);

	let row: React.ReactNode;
	if (variant === "calm") {
		// t3code: one capsule holding +, the field and send.
		row = (
			<HStack
				alignment="bottom"
				modifiers={[
					glassEffect({
						cornerRadius: 26,
						glass: { interactive: true, variant: "regular" },
						shape: "roundedRectangle",
					}),
				]}
				spacing={0}
			>
				<Button modifiers={[buttonStyle("borderless")]} onPress={noop}>
					<Image
						color={muted}
						modifiers={[padding({ horizontal: 14, vertical: 14 })]}
						size={18}
						systemName="plus"
					/>
				</Button>
				{input}
				<HStack modifiers={[padding({ bottom: 6, trailing: 6 })]}>
					{send(4, "arrow.up")}
				</HStack>
			</HStack>
		);
	} else if (variant === "signal") {
		// WhatsApp: + | capsule with a smiley | send.
		row = (
			<HStack alignment="bottom" spacing={8}>
				{plus}
				<HStack alignment="bottom" modifiers={[capsule]} spacing={0}>
					{input}
					<Image
						color={muted}
						modifiers={[padding({ bottom: 12, trailing: 12 })]}
						size={20}
						systemName="face.smiling"
					/>
				</HStack>
				{send(6, "paperplane.fill")}
			</HStack>
		);
	} else {
		// iMessage: + | capsule; the arrow lives inside the capsule once there's text.
		row = (
			<HStack alignment="bottom" spacing={8}>
				{plus}
				<HStack alignment="bottom" modifiers={[capsule]} spacing={0}>
					{input}
					{canSend ? (
						<HStack modifiers={[padding({ bottom: 5, trailing: 5 })]}>
							<Button
								modifiers={[
									buttonStyle("glassProminent"),
									tint(accent),
									clipShape("circle"),
									controlSize("small"),
								]}
								onPress={onSend}
							>
								<Image
									color={onAccent}
									modifiers={[padding({ horizontal: 0, vertical: 3 })]}
									size={15}
									systemName="arrow.up"
								/>
							</Button>
						</HStack>
					) : (
						<Image
							color={muted}
							modifiers={[padding({ bottom: 13, trailing: 14 })]}
							size={18}
							systemName="mic"
						/>
					)}
				</HStack>
			</HStack>
		);
	}

	return (
		<ThemedHost ignoreSafeArea="keyboard" matchContents={{ vertical: true }}>
			<GlassEffectContainer spacing={8}>{row}</GlassEffectContainer>
		</ThemedHost>
	);
}
