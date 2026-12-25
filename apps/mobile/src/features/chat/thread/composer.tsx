import { useState } from "react";
import { TextInput, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { useThemeFaces } from "@/design/fonts";
import { KeyboardSpacer } from "@/lib/keyboard/keyboard-spacer";
import { useKeyboardLift } from "@/lib/keyboard/use-keyboard-lift";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../copy";

export function Composer({
	onSend,
}: {
	onSend: (text: string) => Promise<boolean>;
}) {
	const [draft, setDraft] = useState("");
	const [sending, setSending] = useState(false);
	const { rest } = useKeyboardLift();
	const placeholder = useTokenColor("muted");
	const faces = useThemeFaces();
	const text = draft.trim();
	const off = sending || text === "";

	const send = async () => {
		setSending(true);
		if (await onSend(text)) {
			// Keeps what was typed while it was on its way.
			setDraft((now) =>
				now.startsWith(draft) ? now.slice(draft.length) : now
			);
		}
		setSending(false);
	};

	return (
		<View className="px-gutter pt-2" style={{ paddingBottom: rest }}>
			<View className="flex-row items-end gap-2">
				<TextInput
					accessibilityLabel={COPY.composer.field}
					className="max-h-32 min-h-11 flex-1 rounded-3xl bg-surface-secondary px-4 py-3 text-[16px] text-foreground"
					multiline
					onChangeText={setDraft}
					placeholder={COPY.composer.field}
					placeholderTextColor={placeholder}
					style={{ fontFamily: faces.normal }}
					testID="chat-composer"
					value={draft}
				/>
				<GlassButton
					accessibilityRole="button"
					accessibilityState={{ busy: sending, disabled: off }}
					className="h-11 items-center justify-center px-4"
					disabled={off}
					fill={off ? "secondary" : "accent"}
					onPress={send}
					testID="chat-send"
				>
					<AppText
						color={off ? "muted" : "accentForeground"}
						variant="callout"
						weight="semibold"
					>
						{COPY.composer.send}
					</AppText>
				</GlassButton>
			</View>
			<KeyboardSpacer />
		</View>
	);
}
