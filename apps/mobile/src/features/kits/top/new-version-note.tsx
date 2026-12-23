import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { ItemButton } from "../items/item-button";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { KIT_SUBMIT } from "../submit/copy";

const COPY = KIT_SUBMIT.newVersion;

/**
 * On a shelf kit of theirs they changed (#1245): everyone else still has the
 * version before, until they send this one and the team approves it. Once the
 * team has said something of it, `ReviewNote` offers to send it instead, and on a
 * closed kit `NothingLeftNote` does.
 */
export function NewVersionNote() {
	const { actions } = useKitPageScreen();
	const { canSubmit, nothingLeft, onShelf, review } = useReadyKit();
	if (!(onShelf && canSubmit) || review || nothingLeft) {
		return null;
	}
	return (
		<View
			className="mx-gutter gap-3 rounded-card border border-border bg-surface p-4"
			testID="kit-new-version"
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
				label={KIT_SUBMIT.send}
				onPress={actions.putOnShelf}
				testID="kit-send-for-review"
			/>
		</View>
	);
}
