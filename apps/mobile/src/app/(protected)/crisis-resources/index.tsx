import { useLocalSearchParams } from "expo-router";
import { HelpData } from "@/features/care/help/help-data";
import { HelpScreen } from "@/features/care/help/help-screen";

export default function CrisisResourcesRoute() {
	const { from } = useLocalSearchParams<{ from?: string }>();
	return (
		<HelpData from={from} says="toast">
			<HelpScreen />
		</HelpData>
	);
}
