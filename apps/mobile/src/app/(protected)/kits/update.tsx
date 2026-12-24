import { useLocalSearchParams } from "expo-router";
import { UpdateData } from "@/features/kits/update/update-data";
import { UpdateScreen } from "@/features/kits/update/update-screen";

/** What a kit's newer version would change, from its badge in Your kits (#1243). */
export default function KitUpdateRoute() {
	const { installId } = useLocalSearchParams<{ installId?: string }>();
	return (
		<UpdateData installId={installId}>
			<UpdateScreen />
		</UpdateData>
	);
}
