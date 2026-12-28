import { useLocalSearchParams } from "expo-router";
import { RosterData } from "@/features/chat/asking/roster-data";
import { RosterScreen } from "@/features/chat/asking/roster-screen";

export default function RosterRoute() {
	const { specialty, stepId } = useLocalSearchParams<{
		specialty?: string;
		stepId?: string;
	}>();
	return (
		<RosterData route={{ specialty, stepId }}>
			<RosterScreen />
		</RosterData>
	);
}
