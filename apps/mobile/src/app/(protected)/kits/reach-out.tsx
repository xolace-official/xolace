import { useLocalSearchParams } from "expo-router";
import { ReachOutData } from "@/features/kits/reach-out/reach-out-data";
import { ReachOutScreen } from "@/features/kits/reach-out/reach-out-screen";

/** The sheet that fills a kit's reach out slot, from its card (#1235). */
export default function ReachOutRoute() {
	const { installId, itemKey, slot } = useLocalSearchParams<{
		installId: string;
		itemKey: string;
		slot: string;
	}>();
	return (
		<ReachOutData installId={installId} itemKey={itemKey} slot={slot ?? ""}>
			<ReachOutScreen />
		</ReachOutData>
	);
}
