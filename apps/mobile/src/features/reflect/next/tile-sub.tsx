import { useState } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";

interface Props {
	/** Someone's words in place of the tile's own. */
	quote: boolean;
	text: string;
}

/** What a tile says under its title. It keeps a quote's height once one is taken back. */
export function TileSub({ quote, text }: Props) {
	const [held, setHeld] = useState(0);
	return (
		<View
			onLayout={(e) => {
				if (quote) {
					setHeld(e.nativeEvent.layout.height);
				}
			}}
			style={quote ? null : { minHeight: held }}
		>
			<AppText className="text-[13.5px]" color="muted" variant="detail">
				{text}
			</AppText>
		</View>
	);
}
