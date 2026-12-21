// PROTOTYPE (throwaway, #1284). D2's composer on Android: Material 3 in Compose, after
// Google Messages. A tonal "+", a filled TextField with no underline and a mood button
// inside, and a filled send button that's disabled until there's text. The field owns
// its text like the SwiftUI one: JS hears each change, fills go through `field`.
// native-composer.ios.tsx is the SwiftUI material take.
import Add from "@expo/material-symbols/add.xml";
import Mood from "@expo/material-symbols/mood.xml";
import Send from "@expo/material-symbols/send.xml";
import {
	FilledIconButton,
	FilledTonalIconButton,
	Host,
	Icon,
	IconButton,
	Row,
	Shape,
	Text,
	TextField,
	useNativeState,
} from "@expo/ui/jetpack-compose";
import { fillMaxWidth, weight } from "@expo/ui/jetpack-compose/modifiers";
import { useScheme } from "@/design/scheme";
import { useTokenColor } from "@/lib/use-token-color";
import { type FieldHandle, useProto } from "../proto-context";

const noop = () => undefined;
const R = 26;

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
	const fill = useTokenColor("surface-secondary");
	const accent = useTokenColor("accent");
	const scheme = useScheme();
	const text = useNativeState(thread.state.draft);
	return (
		// Compose's own Host: React Native already lifts the composer over the keyboard.
		<Host
			colorScheme={scheme}
			ignoreSafeAreaKeyboardInsets
			matchContents={{ vertical: true }}
			seedColor={accent}
			style={{ width: "100%" }}
		>
			<Row
				horizontalArrangement={{ spacedBy: 8 }}
				modifiers={[fillMaxWidth()]}
				verticalAlignment="bottom"
			>
				<FilledTonalIconButton onClick={noop}>
					<Icon contentDescription="Add" source={Add} />
				</FilledTonalIconButton>
				<TextField
					colors={{
						cursorColor: fg,
						focusedContainerColor: fill,
						focusedIndicatorColor: "transparent",
						unfocusedContainerColor: fill,
						unfocusedIndicatorColor: "transparent",
					}}
					maxLines={6}
					modifiers={[weight(1)]}
					onValueChange={thread.actions.setDraft}
					ref={field as React.Ref<FieldHandle>}
					shape={Shape.RoundedCorner({
						cornerRadii: {
							bottomEnd: R,
							bottomStart: R,
							topEnd: R,
							topStart: R,
						},
					})}
					value={text}
				>
					<TextField.Placeholder>
						<Text color={muted}>Message</Text>
					</TextField.Placeholder>
					<TextField.TrailingIcon>
						<IconButton onClick={noop}>
							<Icon contentDescription="Emoji" source={Mood} tint={muted} />
						</IconButton>
					</TextField.TrailingIcon>
				</TextField>
				<FilledIconButton enabled={canSend} onClick={onSend}>
					<Icon contentDescription="Send" source={Send} />
				</FilledIconButton>
			</Row>
		</Host>
	);
}
