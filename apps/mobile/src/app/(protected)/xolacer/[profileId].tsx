import { useLocalSearchParams, usePathname, useRouter } from "expo-router";
import { CHAT_V1_MOUNTED } from "@/features/chat/mounted";
import { XolacerData } from "@/features/connect/xolacer/xolacer-data";
import { XolacerScreen } from "@/features/connect/xolacer/xolacer-screen";
import { concernParams } from "@/features/feedback/feedback-model";
import { XolacerKits } from "@/features/kits/maker/xolacer-kits";
import { ReturnTo } from "@/lib/return-to";
import { xolacerHref } from "@/lib/xolacer-paths";

export default function XolacerProfileRoute() {
	const { profileId, specialty, stepId } = useLocalSearchParams<{
		profileId: string;
		specialty?: string;
		stepId?: string;
	}>();
	const router = useRouter();
	const pathname = usePathname();
	if (CHAT_V1_MOUNTED) {
		// Links from before Chat v1 still come here.
		return <ReturnTo href={xolacerHref({ profileId, stepId })} />;
	}
	return (
		<XolacerData
			reportTo={(subject) =>
				router.push({
					params: concernParams(subject, pathname),
					pathname: "/feedback",
				})
			}
			route={{ profileId, specialty, stepId }}
		>
			<XolacerScreen Kits={XolacerKits} />
		</XolacerData>
	);
}
