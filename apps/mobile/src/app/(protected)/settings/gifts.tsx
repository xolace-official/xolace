import { GiveData } from "@/features/gifts/give/give-data";
import { GiveScreen } from "@/features/gifts/give/give-screen";

export default function GiveGiftRoute() {
	return (
		<GiveData>
			<GiveScreen />
		</GiveData>
	);
}
