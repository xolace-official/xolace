import { useRouter } from "expo-router";
import { ScrollView } from "react-native";
import { CodeEntry } from "./code-entry";

/**
 * Settings › Claim a gift (#1025): where a gift's code is typed. A code that
 * can be one opens the claim sheet, which looks it up and claims it.
 */
export function EnterCodeScreen() {
	const router = useRouter();
	return (
		<ScrollView
			className="bg-background"
			contentContainerClassName="gap-4 pt-3 pb-10"
			contentInsetAdjustmentBehavior="automatic"
			keyboardShouldPersistTaps="handled"
		>
			<CodeEntry
				onCode={(code) =>
					router.push({ params: { code }, pathname: "/gift/[code]" })
				}
			/>
		</ScrollView>
	);
}
