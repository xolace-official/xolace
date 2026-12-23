import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { ItemButton } from "../items/item-button";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { KIT_SHARE } from "../share/copy";

const COPY = KIT_SHARE.unsent;

/**
 * On a kit of theirs they changed since sending it (#1243): its link still
 * opens the version before, until they send this one. Sending checks it again.
 */
export function UnsentNote() {
	const { share } = useKitPageScreen();
	if (!useReadyKit().unsent) {
		return null;
	}
	return (
		<View
			className="mx-gutter gap-3 rounded-card border border-border bg-surface p-4"
			testID="kit-unsent"
		>
			<View className="gap-1">
				<AppText variant="callout" weight="semibold">
					{COPY.title}
				</AppText>
				<AppText color="muted" variant="footnote">
					{COPY.body}
				</AppText>
			</View>
			<ItemButton
				disabled={share.busy}
				label={share.busy ? KIT_SHARE.getting : COPY.send}
				onPress={share.send}
				testID="kit-send-new-version"
			/>
		</View>
	);
}
