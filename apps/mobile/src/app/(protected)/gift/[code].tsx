import { useLocalSearchParams } from "expo-router";
import { ClaimData } from "@/features/gifts/claim/claim-data";
import { ClaimSheet } from "@/features/gifts/claim/sheet/claim-sheet";

/** A gift's claim sheet, for the code in its path: `/gift/K7QX-29PM`, as the gift link's (#1027). */
export default function GiftRoute() {
	const { code } = useLocalSearchParams<{ code: string }>();
	// Keyed by the code: a second gift link opened over this sheet starts its
	// own lookup, never claiming a code its details weren't shown for.
	return (
		<ClaimData code={code ?? ""} key={code ?? ""}>
			<ClaimSheet />
		</ClaimData>
	);
}
