import { useLocalSearchParams } from "expo-router";
import { AppealScreen } from "@/features/kits/appeal/appeal-screen";
import { useAppeal } from "@/features/kits/appeal/use-appeal";

/** Asking for another look at a kit the team turned down (#1245). */
export default function AppealKitRoute() {
	const { kitId } = useLocalSearchParams<{ kitId?: string }>();
	return <AppealScreen {...useAppeal(kitId ?? "")} />;
}
