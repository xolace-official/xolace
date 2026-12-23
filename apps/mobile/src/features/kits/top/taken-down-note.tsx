import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { useReadyKit } from "../kit-page-data";
import { ReviewWhy } from "../review-why";
import { KIT_SUBMIT } from "../submit/copy";

/** On a kit of theirs that was taken down (#1248): why, and that it's for good. */
export function TakenDownNote() {
	const { takenDown } = useReadyKit();
	if (!takenDown) {
		return null;
	}
	return (
		<View
			className="mx-gutter gap-1 rounded-card border border-border bg-surface p-4"
			testID="kit-taken-down"
		>
			<AppText variant="callout" weight="semibold">
				{KIT_SUBMIT.takenDown.title}
			</AppText>
			<ReviewWhy note={takenDown.note} reason={takenDown.reason} />
			<AppText color="muted" variant="footnote">
				{KIT_SUBMIT.takenDown.body}
			</AppText>
		</View>
	);
}
