import { useLocalSearchParams } from "expo-router";
import { XolacerData } from "@/features/chat/asking/xolacer-data";
import { XolacerScreen } from "@/features/chat/asking/xolacer-screen";
import { XolacerKits } from "@/features/kits/maker/xolacer-kits";

export default function XolacerRoute() {
	const { profileId, stepId } = useLocalSearchParams<{
		profileId: string;
		stepId?: string;
	}>();
	return (
		<XolacerData key={profileId} route={{ profileId, stepId }}>
			<XolacerScreen Kits={XolacerKits} />
		</XolacerData>
	);
}
