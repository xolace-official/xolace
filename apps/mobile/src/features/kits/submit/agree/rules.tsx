import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { KIT_SUBMIT } from "../copy";

/** What the reviewer checks, in short. The whole of it is the review rules doc. */
export function Rules() {
	const { lines, title, who } = KIT_SUBMIT.rules;
	return (
		<View className="gap-3 rounded-card bg-surface p-4">
			<AppText accessibilityRole="header" variant="headline">
				{title}
			</AppText>
			{lines.map((line) => (
				<AppText color="muted" key={line} variant="footnote">
					{line}
				</AppText>
			))}
			<AppText variant="footnote">{who}</AppText>
		</View>
	);
}
