// PROTOTYPE (throwaway, #1284). D2's composer on iOS < 26: D's SwiftUI composer
// (composer-row.ios.tsx) with system material where it has glass. The field is still a
// SwiftUI TextField, so the native loupe and edit menu come with it on every iOS, and
// fills still go through `field`. iOS 18 Messages' row: a plain "+", a material capsule
// with a hairline, and the send button filled in the accent.
import {
	Button,
	HStack,
	Image,
	TextField,
	useNativeState,
} from "@expo/ui/swift-ui";
import {
	background,
	border,
	buttonStyle,
	clipShape,
	disabled,
	fixedSize,
	font,
	lineLimit,
	padding,
	shapes,
	tint,
} from "@expo/ui/swift-ui/modifiers";
import { ThemedHost } from "@/components/shared/themed-host";
import { useTokenColor } from "@/lib/use-token-color";
import { useProto } from "../proto-context";

const noop = () => undefined;
const CAPSULE = shapes.roundedRectangle({ cornerRadius: 20 });

export function NativeComposerRow({
	canSend,
	onSend,
}: {
	canSend: boolean;
	onSend: () => void;
}) {
	const { field, thread } = useProto();
	const fg = useTokenColor("foreground");
	const muted = useTokenColor("muted");
	const accent = useTokenColor("accent");
	const onAccent = useTokenColor("accent-foreground");
	const hairline = useTokenColor("separator");
	const text = useNativeState(thread.state.draft);
	return (
		<ThemedHost ignoreSafeArea="keyboard" matchContents={{ vertical: true }}>
			<HStack alignment="bottom" spacing={8}>
				<Button
					modifiers={[
						buttonStyle("borderless"),
						padding({ all: 9 }),
						background({ material: "thin", type: "material" }, shapes.circle()),
						clipShape("circle"),
					]}
					onPress={noop}
				>
					<Image color={fg} size={18} systemName="plus" />
				</Button>
				<HStack
					alignment="bottom"
					modifiers={[
						background({ material: "regular", type: "material" }, CAPSULE),
						border({ content: hairline, width: 0.5 }),
						clipShape("roundedRectangle", 20),
					]}
					spacing={0}
				>
					<TextField
						axis="vertical"
						modifiers={[
							padding({ horizontal: 14, vertical: 9 }),
							font({ size: 17 }),
							lineLimit(6),
							fixedSize({ horizontal: false, vertical: true }),
						]}
						onTextChange={thread.actions.setDraft}
						placeholder="Message"
						ref={field}
						text={text}
					/>
					<Image
						color={muted}
						modifiers={[padding({ bottom: 10, trailing: 12 })]}
						size={19}
						systemName="face.smiling"
					/>
				</HStack>
				<Button
					modifiers={[
						buttonStyle("borderedProminent"),
						tint(canSend ? accent : muted),
						clipShape("circle"),
						disabled(!canSend),
					]}
					onPress={onSend}
				>
					<Image
						color={canSend ? onAccent : fg}
						modifiers={[padding({ horizontal: 1, vertical: 6 })]}
						size={16}
						systemName="paperplane.fill"
					/>
				</Button>
			</HStack>
		</ThemedHost>
	);
}
