import { router, useLocalSearchParams } from "expo-router";
import { KitTimerData } from "@/features/kits/timer/timer-data";
import { minutesParam } from "@/features/kits/timer/timer-model";
import {
	KitTimerGone,
	KitTimerScreen,
} from "@/features/kits/timer/timer-screen";

/** A kit's timer item running, from its card on the kit page (#1235). */
export default function KitTimerRoute() {
	const params = useLocalSearchParams<{
		minutes?: string;
		name?: string;
		toolId?: string;
	}>();
	const minutes = minutesParam(params.minutes);
	if (minutes === null || !params.toolId) {
		return <KitTimerGone onClose={() => router.back()} />;
	}
	return (
		<KitTimerData
			minutes={minutes}
			name={params.name ?? ""}
			toolId={params.toolId}
		>
			<KitTimerScreen />
		</KitTimerData>
	);
}
