import { ClipboardPasteButton } from "expo-clipboard";
import { View } from "react-native";
import { Footnote, SettingsCard } from "@/components/settings-kit/parts";
import { AppText } from "@/components/shared/app-text";
import { useTokenColors } from "@/lib/use-token-color";
import { KIT_PASTE } from "../../copy";
import { usePasteKitLink } from "./use-paste-kit-link";

/** iOS draws the button and its "Paste" itself; it needs a size to show. */
const BUTTON = { height: 40, width: 104 };

/** "Got a kit link?" with the system's Paste button, which asks no permission. */
export function PasteKitLinkRow({
	onPaste,
	refused,
}: {
	onPaste: (text: string) => void;
	refused: boolean;
}) {
	const [accent, onAccent] = useTokenColors(["accent", "accent-foreground"]);
	return (
		<View accessibilityLiveRegion="polite" testID="kit-paste">
			<SettingsCard className="flex-row items-center gap-3 px-4 py-3">
				<View className="flex-1">
					<AppText variant="body" weight="semibold">
						{KIT_PASTE.title}
					</AppText>
					<AppText className="text-foreground/65" variant="caption">
						{KIT_PASTE.line}
					</AppText>
				</View>
				<ClipboardPasteButton
					acceptedContentTypes={["plain-text", "url"]}
					backgroundColor={accent}
					foregroundColor={onAccent}
					onPress={(pasted) =>
						onPaste(pasted.type === "text" ? pasted.text : "")
					}
					style={BUTTON}
				/>
			</SettingsCard>
			{refused ? (
				<Footnote className="text-danger">{KIT_PASTE.notALink}</Footnote>
			) : null}
		</View>
	);
}

/** The row, while it's offered. `onKept`: a kit link was pasted, and waits. */
export function PasteKitLink({ onKept }: { onKept: () => void }) {
	const { offered, paste, refused } = usePasteKitLink(onKept);
	return offered ? <PasteKitLinkRow onPaste={paste} refused={refused} /> : null;
}
