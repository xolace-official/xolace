import type { Id } from "@xolace/backend/dataModel";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { KitRail } from "@/components/support-kit/kit-rail";
import { KIT_SHELF } from "../shelf/copy";
import { KitPeekData } from "../shelf/kit-peek-data";
import { PeekCard } from "../shelf/peek-card";
import { useXolacerKits } from "./use-xolacer-kits";

/** The profile's side padding, which the rail runs past. */
interface Gutter {
	gutter: number;
}

/** The kits a Xolacer has on the shelf, on their profile (#1246). */
export function XolacerKits({
	gutter,
	profileId,
}: Gutter & { profileId: Id<"emotional_profiles"> }) {
	return <XolacerKitsRail gutter={gutter} kits={useXolacerKits(profileId)} />;
}

/** Nothing with no kits. */
function XolacerKitsRail({
	gutter,
	kits,
}: Gutter & { kits: ReturnType<typeof useXolacerKits> }) {
	if (kits.length === 0) {
		return null;
	}
	return (
		<View
			className="gap-3"
			style={{ marginHorizontal: -gutter }}
			testID="xolacer-kits"
		>
			<AppText
				accessibilityRole="header"
				style={{ paddingHorizontal: gutter }}
				variant="headline"
			>
				{KIT_SHELF.byXolacer}
			</AppText>
			<KitPeekData>
				<KitRail
					Card={PeekCard}
					gutter={gutter}
					kits={kits}
					testID="xolacer-kit"
				/>
			</KitPeekData>
		</View>
	);
}
