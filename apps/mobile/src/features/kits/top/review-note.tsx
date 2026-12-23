import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { ItemButton } from "../items/item-button";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { inReview, reviewBody } from "../review-state";
import { ReviewWhy } from "../review-why";
import { KIT_SUBMIT } from "../submit/copy";

const COPY = KIT_SUBMIT.review;

/**
 * On a kit of theirs: in review, or what the team said of it, or of a new
 * version (#1244, #1245), with what they can do about it. Theirs alone.
 */
export function ReviewNote() {
	const { actions } = useKitPageScreen();
	const { canEdit, canSubmit, nothingLeft, onShelf, review, takingBack } =
		useReadyKit();
	// `NothingLeftNote` says it, and asks the same of them.
	if (!review || (nothingLeft && review.state === "content_changes_asked")) {
		return null;
	}
	const { title } = COPY[review.state];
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
					{reviewBody(review, nothingLeft)}
				</AppText>
				{review.appealUsed ? (
					<AppText color="muted" variant="footnote">
						{COPY.appealUsed}
					</AppText>
				) : null}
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
