import { useLocalSearchParams } from "expo-router";
import { KitPageData } from "@/features/kits/kit-page-data";
import { kitPageFrom } from "@/features/kits/kit-page-model";
import { KitPageScreen } from "@/features/kits/kit-page-screen";

/** A support kit's page, from Explore's shelf or "Your kits" (`from=installed`); links come later. */
export default function KitRoute() {
	const { from, kitId } = useLocalSearchParams<{
		from?: string;
		kitId: string;
	}>();
	return (
		<KitPageData from={kitPageFrom(from)} kitId={kitId}>
			<KitPageScreen />
		</KitPageData>
	);
}
