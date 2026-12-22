import { ClipboardPasteButton } from "expo-clipboard";
import { View } from "react-native";
import { Footnote, SettingsCard } from "@/components/settings-kit/parts";
import { SheetButton } from "@/components/settings-kit/sheet-button";
import { AppText } from "@/components/shared/app-text";
import { useTokenColors } from "@/lib/use-token-color";
import { KIT_PASTE } from "../../copy";
import type { usePasteKitLink } from "./use-paste-kit-link";

interface PasteProps {
	onPaste: (text: string) => void;
	refused: boolean;
}

/** iOS draws the button and its "Paste" itself; it needs a size to show. */
const BUTTON = { height: 40, width: 104 };

/** The system's Paste button, which asks no permission. */
function PasteButton({ onPaste }: Pick<PasteProps, "onPaste">) {
	const [accent, onAccent] = useTokenColors(["accent", "accent-foreground"]);
	return (
		<ClipboardPasteButton
			acceptedContentTypes={["plain-text", "url"]}
			backgroundColor={accent}
			foregroundColor={onAccent}
			onPress={(pasted) => onPaste(pasted.type === "text" ? pasted.text : "")}
			style={BUTTON}
		/>
	);
}

/** "Got a kit link?" under the gift code, in the sheet that asks for one. */
export function PasteKitLinkRow({ onPaste, refused }: PasteProps) {
	return (
		<View testID="kit-paste">
			<SettingsCard className="flex-row items-center gap-3 px-4 py-3">
				<View className="flex-1">
					<AppText variant="body" weight="semibold">
						{KIT_PASTE.title}
					</AppText>
					<AppText className="text-foreground/65" variant="caption">
						{KIT_PASTE.line}
					</AppText>
				</View>
				<PasteButton onPaste={onPaste} />
			</SettingsCard>
			{refused ? (
				<Footnote className="text-danger">{KIT_PASTE.notALink}</Footnote>
			) : null}
		</View>
	);
}

/**
 * "Got a kit link?" on its own, for whoever isn't asked for a gift code: they
 * came in to an account they had, or for a gift (#1242). Opened again, it has
 * no button and says the way that still works.
 */
export function KitLinkSheet({
	kit,
	onClose,
}: {
	kit: ReturnType<typeof usePasteKitLink>;
	onClose: () => void;
}) {
	return (
		<View className="gap-5 pt-9 pb-8" testID="kit-link-sheet">
			<View className="items-center gap-2 px-6">
				<AppText
					accessibilityRole="header"
					center
					variant="title"
					weight="semibold"
				>
					{KIT_PASTE.title}
				</AppText>
				{kit.offered === undefined ? null : (
					<AppText center className="text-foreground/65" variant="body">
						{kit.offered ? KIT_PASTE.line : KIT_PASTE.tapAgain}
					</AppText>
				)}
			</View>
			{kit.offered ? (
				<View className="items-center">
					<PasteButton onPaste={kit.paste} />
				</View>
			) : null}
			{kit.refused ? (
				<Footnote className="text-center text-danger">
					{KIT_PASTE.notALink}
				</Footnote>
			) : null}
			<View className="px-gutter">
				<SheetButton label={KIT_PASTE.notNow} onPress={onClose} />
			</View>
		</View>
	);
}
