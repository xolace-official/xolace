import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { ItemButton } from "../items/item-button";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { KIT_SUBMIT } from "../submit/copy";

const COPY = KIT_SUBMIT.nothingLeft;

/**
 * On a shelf kit of theirs that's closed because nothing in it opens any more
 * (#1245): why, and how it opens again. While a review has something to say,
 * `ReviewNote` holds the buttons.
 */
export function NothingLeftNote() {
	const { actions } = useKitPageScreen();
	const { canEdit, canSubmit, nothingLeft, review } = useReadyKit();
	if (!nothingLeft) {
		return null;
	}
	const reviewHasButtons = review && review.state !== "content_changes_asked";
	return (
		<View
			className="mx-gutter gap-3 rounded-card border border-border bg-surface p-4"
			testID="kit-nothing-left"
		>
			<View className="gap-1">
				<AppText variant="callout" weight="semibold">
					{COPY.title}
				</AppText>
				<AppText color="muted" variant="footnote">
					{COPY.body}
				</AppText>
			</View>
			{canEdit && !reviewHasButtons ? (
				<ItemButton
					label={KIT_SUBMIT.review.edit}
					onPress={actions.editKit}
					testID="kit-nothing-left-edit"
				/>
			) : null}
			{canSubmit && !reviewHasButtons ? (
				<ItemButton
					label={KIT_SUBMIT.send}
					onPress={actions.putOnShelf}
					quiet
					testID="kit-nothing-left-send"
				/>
			) : null}
		</View>
	);
}
