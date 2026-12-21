import { YourKitsData } from "@/features/kits/mine/your-kits-data";
import { YourKitsScreen } from "@/features/kits/mine/your-kits-screen";

/** "Your kits", from You and from the "Added to your kits · View" toast. */
export default function YourKitsRoute() {
	return (
		<YourKitsData>
			<YourKitsScreen />
		</YourKitsData>
	);
}
