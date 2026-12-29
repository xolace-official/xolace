import { useIsFocused } from "expo-router/react-navigation";
import { ScrollView, type TextInstance, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useScreenReaderFocus } from "@/lib/use-screen-reader-focus";
import { COPY } from "./copy";

/**
 * All of chat for someone Xolace took it from: why, and where help is. It can take the place of
 * what they were reading, so a screen reader starts at its title.
 */
export function Banned({
	left,
	onCopy,
	onEmail,
	onHelp,
	top,
}: {
	/** What they hadn't sent in the chat they had open. This phone keeps it no longer. */
	left?: string;
	onCopy?: (text: string) => void;
	onEmail: () => void;
	onHelp: () => void;
	/** How much of the top a header covers, where it isn't the native one. */
	top?: number;
}) {
	const title = useScreenReaderFocus<TextInstance>(useIsFocused());
	const { body, email, mistake } = COPY.banned;
	return (
		<ScrollView
			alwaysBounceVertical={false}
			className="flex-1 bg-background"
			contentContainerClassName="grow items-center justify-center gap-8 px-8 pb-safe-offset-8"
			contentContainerStyle={{ paddingTop: top }}
			contentInsetAdjustmentBehavior={top === undefined ? "automatic" : "never"}
			testID="chat-banned"
		>
			<View className="max-w-90 gap-3">
				<AppText
					accessibilityRole="header"
					center
					ref={title}
					variant="headline"
				>
					{COPY.banned.title}
				</AppText>
				<AppText center color="muted" variant="callout">
					{body}
				</AppText>
				<AppText center color="muted" variant="callout">
					{mistake}
				</AppText>
			</View>
			<View className="items-center gap-3">
				<Pill isHelp label={COPY.help} onPress={onHelp} testID="banned-help" />
				{left && onCopy ? (
					<Pill
						label={COPY.gone.left.copy}
						onPress={() => onCopy(left)}
						testID="banned-copy"
					/>
				) : null}
				<Pill label={email} onPress={onEmail} testID="banned-email" />
			</View>
		</ScrollView>
	);
}

function Pill({
	isHelp = false,
	label,
	onPress,
	testID,
}: {
	isHelp?: boolean;
	label: string;
	onPress: () => void;
	testID: string;
}) {
	return (
		<PressScale
			accessibilityRole="button"
			className={cn(
				"min-h-11 justify-center rounded-full px-5 py-2.5",
				isHelp ? "bg-danger-wash" : "bg-accent-wash"
			)}
			onPress={onPress}
			testID={testID}
		>
			<AppText
				center
				color={isHelp ? "dangerInk" : "accentInk"}
				variant="callout"
				weight="semibold"
			>
				{label}
			</AppText>
		</PressScale>
	);
}
