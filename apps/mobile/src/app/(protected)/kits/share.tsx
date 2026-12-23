import { useLocalSearchParams } from "expo-router";
import { ShareAskData } from "@/features/kits/share/share-ask-data";
import { ShareAskScreen } from "@/features/kits/share/share-ask-screen";
import { askFrom } from "@/features/kits/share/share-model";

/** The sheet before a maker's link goes out (#1240), or a fix of it to the team (#1247). */
export default function ShareKitRoute() {
	const { fix, kitId, shareId, ...ask } = useLocalSearchParams<{
		fix?: string;
		flagged?: string;
		kitId?: string;
		name?: string;
		piece?: string;
		shareId?: string;
	}>();
	return (
		<ShareAskData
			ask={askFrom(ask)}
			fix={fix === "1"}
			kit={shareId ? { shareId } : { kitId: kitId ?? "" }}
		>
			<ShareAskScreen />
		</ShareAskData>
	);
}
