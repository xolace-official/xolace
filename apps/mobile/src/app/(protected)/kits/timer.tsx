import { router, useLocalSearchParams } from "expo-router";
import { KitTimerData } from "@/features/kits/timer/timer-data";
import { minutesParam } from "@/features/kits/timer/timer-model";
import {
	KitTimerGone,
	KitTimerScreen,
} from "@/features/kits/timer/timer-screen";

/**
 * A kit's timer item running, from its card on the kit page (#1235). It
 * starts from the minutes and name the card passed, so it runs offline, and
 * reads the item from their copy: kits switched off, or a link to an item
 * that isn't theirs, closes it as the other kit routes do.
 */
export default function KitTimerRoute() {
	const { installId, itemKey, minutes, name } = useLocalSearchParams<{
		installId?: string;
		itemKey?: string;
		minutes?: string;
		name?: string;
	}>();
	if (!(installId && itemKey)) {
		return <KitTimerGone onClose={() => router.back()} />;
	}
	const passed = minutesParam(minutes);
	return (
		<KitTimerData
			installId={installId}
			itemKey={itemKey}
			start={passed && name ? { minutes: passed, name } : null}
		>
			<KitTimerScreen />
		</KitTimerData>
	);
}
