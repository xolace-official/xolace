import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Fade } from "./fade";

/** Where the composer would be, when they can't send: why. */
export function ClosedNote({
	onHeight,
	rest,
	text,
}: {
	onHeight: (height: number) => void;
	/** The space under it. */
	rest: number;
	text: string;
}) {
	return (
		<View
			className="px-gutter pt-3"
			onLayout={(event) => onHeight(event.nativeEvent.layout.height)}
			style={{ paddingBottom: rest }}
		>
			<Fade underText />
			<View className="min-h-11 justify-center">
				<AppText center color="muted" testID="chat-closed" variant="footnote">
					{text}
				</AppText>
			</View>
		</View>
	);
}
