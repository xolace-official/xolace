import { useLocalSearchParams } from "expo-router";
import { KitPageData } from "@/features/kits/kit-page-data";
import { KitPageScreen } from "@/features/kits/kit-page-screen";
import { kitLinkOrigin } from "@/features/kits/link/kit-link-model";

/** The kit a share link opens (#1240): `xolace://kit/<id>`, or its web link. */
export default function KitLinkRoute() {
	const { origin, shareId } = useLocalSearchParams<{
		origin?: string;
		shareId: string;
	}>();
	return (
		<KitPageData
			at={{ origin: kitLinkOrigin(origin), shareId }}
			from="link"
			key={shareId}
		>
			<KitPageScreen />
		</KitPageData>
	);
}
