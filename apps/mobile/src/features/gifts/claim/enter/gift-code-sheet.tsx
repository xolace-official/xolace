import { type ReactNode, useState } from "react";
import { View } from "react-native";
import { SheetButton } from "@/components/settings-kit/sheet-button";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { useSheetBottom } from "@/lib/keyboard/use-sheet-bottom";
import { useTokenColors } from "@/lib/use-token-color";
import { GIFTS_COPY, GIFTS_ICONS } from "../../copy";
import { CodeEntry } from "./code-entry";

const C = GIFTS_COPY.claim;
/** The gift mark over the title, the claim sheet's size. */
const MARK_SIZE = 36;
const BOTTOM = 32;

/**
 * "Have a gift code?" (#1027). Signed out (`keep`), the code is kept on the
 * device and the sheet says so; it opens once sign-in and signup finish.
 * After onboarding, the code goes straight to the claim sheet.
 */
export function GiftCodeSheet({
	autoFocus,
	children,
	keep,
	onCode,
	onClose,
}: {
	/** False while the keyboard would cover `children`; turned true later, it focuses then. */
	autoFocus?: boolean;
	/** What else they may have come with, under the code. */
	children?: ReactNode;
	keep: boolean;
	onCode: (code: string) => void;
	onClose: () => void;
}) {
	const [accent] = useTokenColors(["accent"]);
	const bottom = useSheetBottom(BOTTOM);
	const [saved, setSaved] = useState(false);
	const title = saved ? C.prompt.saved.title : C.prompt.title;
	const line = saved ? C.prompt.saved.line : C.prompt.line;
	return (
		<View className="gap-4 pt-9" style={bottom}>
			<View
				accessibilityLiveRegion="polite"
				className="items-center gap-2 px-6"
			>
				<Icon color={accent} name={GIFTS_ICONS.gift} size={MARK_SIZE} />
				<AppText className="text-center" variant="title" weight="semibold">
					{title}
				</AppText>
				<AppText className="text-center text-foreground/65" variant="body">
					{line}
				</AppText>
			</View>
			{saved ? null : (
				<CodeEntry
					autoFocus={autoFocus}
					footnote={keep ? C.prompt.keepLine : undefined}
					onCode={(code) => {
						onCode(code);
						if (keep) {
							setSaved(true);
						}
					}}
				/>
			)}
			{children}
			<View className="px-gutter">
				<SheetButton
					label={saved ? C.buttons.done : C.buttons.notNow}
					onPress={onClose}
				/>
			</View>
		</View>
	);
}
