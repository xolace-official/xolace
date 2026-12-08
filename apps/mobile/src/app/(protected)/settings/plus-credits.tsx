import { PlusCreditsData } from "@/features/settings/plus-credits/plus-credits-data";
import { PlusCreditsScreen } from "@/features/settings/plus-credits/plus-credits-screen";

export default function PlusCreditsRoute() {
	return (
		<PlusCreditsData>
			<PlusCreditsScreen />
		</PlusCreditsData>
	);
}
