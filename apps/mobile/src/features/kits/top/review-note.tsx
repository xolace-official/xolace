import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { ItemButton } from "../items/item-button";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { KIT_SUBMIT } from "../submit/copy";
import { ReviewWhy } from "../submit/review-why";

const COPY = KIT_SUBMIT.review;

/** On a kit of theirs: in review, or what the team said of it (#1244). Theirs alone. */
export function ReviewNote() {
	const { actions } = useKitPageScreen();
	const { canEdit, canSubmit, review, takingBack } = useReadyKit();
	if (!review) {
		return null;
	}
	const { body, title } = COPY[review.state];
	return (
		<View
			className="mx-gutter gap-3 rounded-card border border-border bg-surface p-4"
			testID="kit-review"
		>
			<View className="gap-1">
				<AppText variant="callout" weight="semibold">
					{title}
				</AppText>
				<ReviewWhy note={review.note} reason={review.reason} />
				<AppText color="muted" variant="footnote">
					{body}
				</AppText>
			</View>
			{review.state === "waiting" ? (
				<ItemButton
					disabled={takingBack}
					label={COPY.takeBack}
					onPress={actions.takeBack}
					quiet
					testID="kit-review-take-back"
				/>
			) : null}
			{review.state === "changes_asked" && canEdit ? (
				<ItemButton
					label={COPY.edit}
					onPress={actions.editKit}
					testID="kit-review-edit"
				/>
			) : null}
			{review.state === "changes_asked" && canSubmit ? (
				<ItemButton
					label={COPY.again}
					onPress={actions.putOnShelf}
					quiet
					testID="kit-review-again"
				/>
			) : null}
		</View>
	);
}
