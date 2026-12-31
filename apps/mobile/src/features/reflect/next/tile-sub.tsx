import { useState } from "react";
import { type LayoutChangeEvent, View } from "react-native";
import { AppText } from "@/components/shared/app-text";

interface Props {
	/** Someone's words, in place of the tile's own. */
	quote?: string;
	text: string;
}

const Sub = ({ text }: { text: string }) => (
	<AppText className="text-[13.5px]" color="muted" variant="detail">
		{text}
	</AppText>
);

/**
 * What a tile says under its title. A quote is given the height of the taller of it and the
 * tile's own words, and keeps it once taken back, so the tiles below never move.
 */
export function TileSub({ quote, text }: Props) {
	const [held, setHeld] = useState(0);
	const hold = (e: LayoutChangeEvent) => {
		const { height } = e.nativeEvent.layout;
		setHeld((h) => Math.max(h, height));
	};
	if (quote === undefined) {
		return (
			<View style={{ minHeight: held }}>
				<Sub text={text} />
			</View>
		);
	}
	return (
		<View style={{ minHeight: held }}>
			<View onLayout={hold}>
				<Sub text={quote} />
			</View>
			<View
				accessibilityElementsHidden
				className="absolute inset-x-0 top-0 opacity-0"
				importantForAccessibility="no-hide-descendants"
				onLayout={hold}
			>
				<Sub text={text} />
			</View>
		</View>
	);
}
