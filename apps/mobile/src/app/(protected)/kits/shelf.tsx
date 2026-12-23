import { useLocalSearchParams } from "expo-router";
import { KitPeekData } from "@/features/kits/shelf/kit-peek-data";
import { ShelfData } from "@/features/kits/shelf/shelf-data";
import { ShelfScreen } from "@/features/kits/shelf/shelf-screen";

/** The kits shelf, from Explore's "See all" and Your kits' "Find a kit". */
export default function KitsShelfRoute() {
	const { from } = useLocalSearchParams<{ from?: string }>();
	return (
		<ShelfData>
			<KitPeekData fromYourKits={from === "yours"}>
				<ShelfScreen />
			</KitPeekData>
		</ShelfData>
	);
}
