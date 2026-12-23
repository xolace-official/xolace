import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { ItemButton } from "../items/item-button";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import type { DelistedKit } from "../kit-page-model";
import { ReviewWhy } from "../review-why";
import { KIT_SUBMIT } from "../submit/copy";
import { SendForReview } from "./send-for-review";

const COPY = KIT_SUBMIT.delisted;

function wordsFor({ by, item, linkFix, linkOnly, paused }: DelistedKit) {
	if (item) {
		return {
			next: paused ? COPY.paused : COPY.item[linkOnly ? "link" : "shelf"],
			title: COPY.item.title(item),
		};
	}
	const { body, title } = COPY[linkOnly ? "link" : "shelf"][by];
	if (by === "team" && paused) {
		return { next: COPY.paused, title };
	}
	return {
		next: by === "team" && linkFix ? COPY.link.team.bodyLink : body,
		title,
	};
}

/**
 * On a kit of theirs that's off the shelf until it's fixed (#1247): what the team
 * said, which item was taken down (#1248), or only that a report is being looked at. While a review has something to
 * say, `ReviewNote` holds the buttons and what comes next.
 */
export function DelistedNote() {
	const { actions } = useKitPageScreen();
	const { canEdit, delisted, review } = useReadyKit();
	if (!delisted) {
		return null;
	}
	const { by, note, reason } = delisted;
	const { next, title } = wordsFor(delisted);
	return (
		<View
			className="mx-gutter gap-3 rounded-card border border-border bg-surface p-4"
			testID="kit-delisted"
		>
			<View className="gap-1">
				<AppText variant="callout" weight="semibold">
					{title}
				</AppText>
				<ReviewWhy note={note} reason={reason} />
				{by === "team" && review ? null : (
					<AppText color="muted" variant="footnote">
						{next}
					</AppText>
				)}
			</View>
			{canEdit && !review ? (
				<ItemButton
					label={KIT_SUBMIT.review.edit}
					onPress={actions.editKit}
					testID="kit-delisted-edit"
				/>
			) : null}
			{review ? null : (
				<SendForReview label={KIT_SUBMIT.send} testID="kit-delisted-send" />
			)}
		</View>
	);
}
