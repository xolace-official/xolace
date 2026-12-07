import { useLocalSearchParams } from "expo-router";
import { ClaimData } from "@/features/gifts/claim/claim-data";
import { ClaimSheet } from "@/features/gifts/claim/sheet/claim-sheet";

/** A gift's claim sheet, for the code in its path: `/gift/K7QX-29PM`, as the gift link's (#1027). */
export default function GiftRoute() {
	const { code } = useLocalSearchParams<{ code: string }>();
	return (
		<ClaimData code={code ?? ""}>
			<ClaimSheet />
		</ClaimData>
	);
}
