import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { ItemButton } from "../items/item-button";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import type { HeldBackKit } from "../kit-page-model";
import { KIT_SUBMIT } from "../submit/copy";

const COPY = KIT_SUBMIT.heldBack;

const stepsOf = ({ forWhen, items, name }: HeldBackKit): string =>
	[
		...items.map(COPY.item),
		...(name ? [COPY.name] : []),
		...(forWhen ? [COPY.forWhen] : []),
	]
		.map((step) => `• ${step}`)
		.join("\n");

/** On a remix of theirs that has something from what was taken down (#1248): what to take out before it can go to anyone. */
export function HeldBackNote() {
	const { actions } = useKitPageScreen();
	const { canEdit, heldBack } = useReadyKit();
	if (!heldBack) {
		return null;
	}
	return (
		<View
			className="mx-gutter gap-3 rounded-card border border-border bg-surface p-4"
			testID="kit-held-back"
		>
			<View className="gap-1">
				<AppText variant="callout" weight="semibold">
					{COPY.title}
				</AppText>
				<AppText color="muted" variant="footnote">
					{COPY.body}
				</AppText>
				<AppText variant="footnote">{stepsOf(heldBack)}</AppText>
			</View>
			{canEdit ? (
				<ItemButton
					label={KIT_SUBMIT.review.edit}
					onPress={actions.editKit}
					testID="kit-held-back-edit"
				/>
			) : null}
		</View>
	);
}
