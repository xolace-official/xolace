import { useLocalSearchParams } from "expo-router";
import { PrimerData } from "@/features/chat/asking/primer-data";
import { PrimerScreen } from "@/features/chat/asking/primer-screen";
import { ReturnTo } from "@/lib/return-to";

export default function PrimerRoute() {
	const { profileId, stepId } = useLocalSearchParams<{
		profileId?: string;
		stepId?: string;
	}>();
	return profileId ? (
		<PrimerData key={profileId} route={{ profileId, stepId }}>
			<PrimerScreen />
		</PrimerData>
	) : (
		<ReturnTo href="/xolacers" />
	);
}
