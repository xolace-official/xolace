import { useIsFocused } from "expo-router/react-navigation";
import { useState } from "react";
import { View } from "react-native";
import { useSeeingPieces } from "@/features/pieces/notice/use-notice";
import { PiecesData } from "@/features/pieces/pieces-data";
import { PiecesScreen } from "@/features/pieces/pieces-screen";

/**
 * Native tabs mount every tab at launch; Make asks for the maker's pieces
 * only once it has been opened.
 */
export default function MakeRoute() {
	const isFocused = useIsFocused();
	const [everFocused, setEverFocused] = useState(isFocused);
	useSeeingPieces(isFocused);
	if (isFocused && !everFocused) {
		setEverFocused(true);
	}
	if (!everFocused) {
		return <View className="flex-1 bg-background" />;
	}
	return (
		<PiecesData>
			<PiecesScreen />
		</PiecesData>
	);
}
