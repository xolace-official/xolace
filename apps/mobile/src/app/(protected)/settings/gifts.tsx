import { useLocalSearchParams } from "expo-router";
import { GiveData } from "@/features/gifts/give/give-data";
import { GiveScreen } from "@/features/gifts/give/give-screen";

/** `?show=given` opens it at "Gifts you've given" (a claimed gift's push, #1032). */
export default function GiveGiftRoute() {
	const { show } = useLocalSearchParams<{ show?: string }>();
	return (
		<GiveData>
			<GiveScreen toGiven={show === "given"} />
		</GiveData>
	);
}
