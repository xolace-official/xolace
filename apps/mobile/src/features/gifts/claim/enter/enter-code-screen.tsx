import { useRouter } from "expo-router";
import { ScrollView, View } from "react-native";
import { KeyboardSpacer } from "@/lib/keyboard/keyboard-spacer";
import { noteGiftOpened } from "../../link/pending-gift";
import { CodeField, CodeNextButton, useCodeEntry } from "./code-entry";

/**
 * Settings › Claim a gift (#1025): where a gift's code is typed. A code that
 * can be one opens the claim sheet, which looks it up and claims it. The
 * button sits at the bottom, and over the keyboard while it is up.
 */
export function EnterCodeScreen() {
	const router = useRouter();
	const entry = useCodeEntry((code) => {
		// The newest code: nothing kept earlier opens after it.
		noteGiftOpened();
		router.push({ params: { code }, pathname: "/gift/[code]" });
	});
	return (
		<View className="flex-1 bg-background">
			<ScrollView
				className="flex-1"
				contentContainerClassName="gap-4 pt-3 pb-6"
				contentInsetAdjustmentBehavior="automatic"
				keyboardShouldPersistTaps="handled"
			>
				<CodeField entry={entry} />
			</ScrollView>
			<View className="px-gutter pt-2 pb-safe-or-4">
				<CodeNextButton entry={entry} />
			</View>
			<KeyboardSpacer />
		</View>
	);
}
