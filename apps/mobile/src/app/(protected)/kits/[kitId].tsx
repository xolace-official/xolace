import { useLocalSearchParams } from "expo-router";
import { KitPageData } from "@/features/kits/kit-page-data";
import { kitPageFrom } from "@/features/kits/kit-page-model";
import { KitPageScreen } from "@/features/kits/kit-page-screen";

/** A support kit's page, at `item` when one was offered (#1251); from Explore's shelf or "Your kits" (`from=installed`). A share link's: `kit/[shareId]`. */
export default function KitRoute() {
	const { from, item, kitId } = useLocalSearchParams<{
		from?: string;
		item?: string;
		kitId: string;
	}>();
	return (
		<KitPageData at={{ kitId }} from={kitPageFrom(from)}>
			<KitPageScreen item={item} />
		</KitPageData>
	);
}
