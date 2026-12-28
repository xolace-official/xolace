import { useLocalSearchParams } from "expo-router";
import { XolacerData } from "@/features/chat/asking/xolacer-data";
import { XolacerScreen } from "@/features/chat/asking/xolacer-screen";
import { XolacerKits } from "@/features/kits/maker/xolacer-kits";

export default function XolacerRoute() {
	const { profileId, stepId, writing } = useLocalSearchParams<{
		profileId: string;
		stepId?: string;
		writing?: string;
	}>();
	return (
		<XolacerData key={profileId} route={{ profileId, stepId, writing }}>
			<XolacerScreen Kits={XolacerKits} />
		</XolacerData>
	);
}
