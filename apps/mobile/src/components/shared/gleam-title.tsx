import { View } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import { GleamWords } from "@/components/shared/gleam-words";

const WORD_GAP = 0.22;

interface Props {
	at: number;
	clock: SharedValue<number>;
	line: number;
	reduced: boolean;
	rows: readonly string[];
	size: number;
	step: number;
	tracking: number;
}

export function GleamTitle({ rows, ...words }: Props) {
	return (
		<View
			accessibilityLabel={rows.join(" ")}
			accessibilityRole="header"
			accessible
		>
			<GleamWords {...words} face="font-display" gap={WORD_GAP} rows={rows} />
		</View>
	);
}
