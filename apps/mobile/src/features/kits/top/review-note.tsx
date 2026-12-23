import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { ItemButton } from "../items/item-button";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { inReview } from "../review-state";
import { ReviewWhy } from "../review-why";
import { KIT_SUBMIT } from "../submit/copy";

const COPY = KIT_SUBMIT.review;

/**
 * On a kit of theirs: in review, or what the team said of it, or of a new
 * version (#1244, #1245), with what they can do about it. Theirs alone.
 */
export function ReviewNote() {
	const { actions } = useKitPageScreen();
	const { canEdit, canSubmit, onShelf, review, takingBack } = useReadyKit();
	if (!review) {
		return null;
	}
	const { body, title } = COPY[review.state];
	const waiting = inReview(review);
	// Off the shelf, a rejection isn't answered by changing the kit.
	const changeable = canEdit && (onShelf || review.state === "changes_asked");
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
			{waiting ? (
				<ItemButton
					disabled={takingBack}
					label={COPY.takeBack}
					onPress={actions.takeBack}
					quiet
					testID="kit-review-take-back"
				/>
			) : null}
			{!waiting && changeable ? (
				<ItemButton
					label={COPY.edit}
					onPress={actions.editKit}
					testID="kit-review-edit"
				/>
			) : null}
			{!waiting && canSubmit ? (
				<ItemButton
					label={COPY.again}
					onPress={actions.putOnShelf}
					quiet
					testID="kit-review-again"
				/>
			) : null}
			{review.canAppeal ? (
				<ItemButton
					label={COPY.appeal}
					onPress={actions.appeal}
					quiet={changeable}
					testID="kit-review-appeal"
				/>
			) : null}
		</View>
	);
}
