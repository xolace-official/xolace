import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { tap } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../../copy";

const CLOSE = { android: "close", ios: "xmark" } as const;

/** Over the field while a message is in it to edit, with a way out of that. */
export function EditingBar({ onCancel }: { onCancel: () => void }) {
	const muted = useTokenColor("muted");
	return (
		<View className="flex-row items-center justify-between pr-1 pb-2 pl-4">
			<AppText color="muted" variant="footnote" weight="semibold">
				{COPY.composer.editing}
			</AppText>
			<PressScale
				accessibilityLabel={COPY.composer.cancelEdit}
				className="size-8 items-center justify-center"
				haptic={tap}
				hitSlop={8}
				onPress={onCancel}
				testID="chat-edit-cancel"
			>
				<Icon color={muted} name={CLOSE} size={14} />
			</PressScale>
		</View>
	);
}
