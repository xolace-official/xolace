import { useLocalSearchParams } from "expo-router";
import { GiveData } from "@/features/gifts/give/give-data";
import { GiveScreen } from "@/features/gifts/give/give-screen";

/**
 * `?show=given` opens it at "Gifts you've given" (a claimed gift's push,
 * #1032); `t`, the tap's time, is new on each tap.
 */
export default function GiveGiftRoute() {
	const { show, t } = useLocalSearchParams<{ show?: string; t?: string }>();
	return (
		<GiveData>
			<GiveScreen toGiven={show === "given" ? (t ?? show) : undefined} />
		</GiveData>
	);
}
