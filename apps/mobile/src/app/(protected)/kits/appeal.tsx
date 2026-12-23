import { useLocalSearchParams } from "expo-router";
import { AppealData } from "@/features/kits/appeal/appeal-data";
import { AppealScreen } from "@/features/kits/appeal/appeal-screen";

/** Asking for another look at a kit the team turned down (#1245). */
export default function AppealKitRoute() {
	const { kitId } = useLocalSearchParams<{ kitId?: string }>();
	return (
		<AppealData kitId={kitId ?? ""}>
			<AppealScreen />
		</AppealData>
	);
}
