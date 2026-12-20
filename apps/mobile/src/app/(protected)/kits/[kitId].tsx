import { useLocalSearchParams } from "expo-router";
import { KitPageData } from "@/features/kits/kit-page-data";
import { KitPageScreen } from "@/features/kits/kit-page-screen";

/** A support kit's page, opened from Explore's shelf (links and "Your kits" come later). */
export default function KitRoute() {
	const { kitId } = useLocalSearchParams<{ kitId: string }>();
	return (
		<KitPageData from="shelf" kitId={kitId}>
			<KitPageScreen />
		</KitPageData>
	);
}
