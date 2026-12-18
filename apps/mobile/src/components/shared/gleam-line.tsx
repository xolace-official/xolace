import { View } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import { GleamWords } from "@/components/shared/gleam-words";

const WORD_GAP = 0.24;

interface Props {
	at: number;
	clock: SharedValue<number>;
	line: number;
	reduced: boolean;
	size: number;
	step: number;
	text: string;
	tracking: number;
}

export function GleamLine({ text, ...words }: Props) {
	return (
		<View accessibilityLabel={text} accessible>
			<GleamWords {...words} face="font-mirror" gap={WORD_GAP} rows={[text]} />
		</View>
	);
}
