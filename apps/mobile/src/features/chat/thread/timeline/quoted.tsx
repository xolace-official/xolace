import { ActivityIndicator, Pressable, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { COPY } from "../../copy";
import type { TimelineItem } from "../../item-text";
import { RemovedIcon } from "../../removed-icon";
import type { Quote } from "../quote";

/** Over a reply: what it is a reply to. A tap goes there, unless it can't be shown. */
export function Quoted({
	finding,
	goTo,
	quote: { itemId, spoken, text },
}: {
	/** It is being asked for. */
	finding: boolean;
	goTo: (itemId: TimelineItem["itemId"]) => void;
	quote: Quote;
}) {
	return (
		<Pressable
			accessibilityHint={itemId && COPY.quote.hint}
			accessibilityLabel={spoken}
			accessibilityRole={itemId ? "button" : "text"}
			accessibilityState={{ busy: finding }}
			className="mb-1 max-w-[70%] flex-row items-center gap-1.5 active:opacity-60"
			disabled={!itemId}
			hitSlop={6}
			onPress={() => itemId && goTo(itemId)}
			testID="quote"
		>
			<View className="w-0.5 self-stretch rounded-full bg-separator" />
			{itemId ? null : <RemovedIcon kind="deleted" size={11} />}
			<AppText
				className="shrink text-[13px]"
				color="muted"
				italic={!itemId}
				numberOfLines={2}
				variant="caption"
			>
				{text}
			</AppText>
			{finding ? <ActivityIndicator className="-my-1" size="small" /> : null}
		</Pressable>
	);
}
