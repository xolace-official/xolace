import { router, useLocalSearchParams } from "expo-router";
import { KitTimerData } from "@/features/kits/timer/timer-data";
import {
	KitTimerGone,
	KitTimerScreen,
} from "@/features/kits/timer/timer-screen";

/**
 * A kit's timer item running, from its card on the kit page (#1235). It reads
 * the item from their copy, so kits switched off, or a link to an item that
 * isn't theirs, closes it as the other kit routes do.
 */
export default function KitTimerRoute() {
	const { installId, itemKey } = useLocalSearchParams<{
		installId?: string;
		itemKey?: string;
	}>();
	if (!(installId && itemKey)) {
		return <KitTimerGone onClose={() => router.back()} />;
	}
	return (
		<KitTimerData installId={installId} itemKey={itemKey}>
			<KitTimerScreen />
		</KitTimerData>
	);
}
