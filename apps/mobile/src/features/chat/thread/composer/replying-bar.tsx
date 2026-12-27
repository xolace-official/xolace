import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { COPY } from "../../copy";
import type { ReplyingTo } from "../quote";
import { CloseButton } from "./close-button";

/** Over the field while the next message is a reply, with a way out of that. */
export function ReplyingBar({
	onCancel,
	to,
}: {
	onCancel: () => void;
	to: ReplyingTo;
}) {
	return (
		<View className="flex-row items-center gap-2.5 pr-1 pb-2 pl-4">
			<View className="w-0.5 self-stretch rounded-full bg-accent" />
			<View accessible className="flex-1">
				<AppText color="accentInk" variant="caption" weight="semibold">
					{to.title}
				</AppText>
				<AppText color="muted" numberOfLines={1} variant="footnote">
					{to.text}
				</AppText>
			</View>
			<CloseButton
				label={COPY.quote.cancel}
				onPress={onCancel}
				testID="chat-reply-cancel"
			/>
		</View>
	);
}
