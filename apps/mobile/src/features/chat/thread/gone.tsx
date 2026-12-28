import { ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { EmptyState } from "@/components/shared/empty-state";
import { COPY } from "../copy";
import { headerHeight } from "./header/thread-header";

/**
 * In place of a chat that isn't theirs to open. `left` is what they hadn't sent in one that was
 * taken from them, which may be nothing. It scrolls where large text doesn't fit.
 */
export function Gone({
	left,
	onCopy,
}: {
	left?: string;
	onCopy: (text: string) => void;
}) {
	const insets = useSafeAreaInsets();
	return (
		<ScrollView
			alwaysBounceVertical={false}
			contentContainerStyle={{
				flexGrow: 1,
				justifyContent: "center",
				paddingBottom: insets.bottom,
				paddingTop: headerHeight(insets.top),
			}}
		>
			{left === undefined ? (
				<EmptyState body={COPY.gone.body} title={COPY.gone.title} />
			) : (
				<Taken left={left} onCopy={onCopy} />
			)}
		</ScrollView>
	);
}

function Taken({
	left,
	onCopy,
}: {
	left: string;
	onCopy: (text: string) => void;
}) {
	const { body, copy, help, title } = COPY.gone.left;
	return (
		<>
			<EmptyState
				action={left ? { label: copy, onPress: () => onCopy(left) } : undefined}
				body={body}
				title={title}
			/>
			<AppText
				accessibilityLabel={help.spoken}
				center
				className="mt-6 px-10"
				color="muted"
				variant="callout"
			>
				{help.text}
			</AppText>
		</>
	);
}
