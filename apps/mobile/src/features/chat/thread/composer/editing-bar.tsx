import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { COPY } from "../../copy";
import { CloseButton } from "./close-button";

/** Over the field while a message is in it to edit, with a way out of that. */
export function EditingBar({ onCancel }: { onCancel: () => void }) {
	return (
		<View className="flex-row items-center justify-between pr-1 pb-2 pl-4">
			<AppText color="muted" variant="footnote" weight="semibold">
				{COPY.composer.editing}
			</AppText>
			<CloseButton
				label={COPY.composer.cancelEdit}
				onPress={onCancel}
				testID="chat-edit-cancel"
			/>
		</View>
	);
}
