import { useLocalSearchParams } from "expo-router";
import { EditItemData } from "@/features/kits/edit-item/edit-item-data";
import { EditItemScreen } from "@/features/kits/edit-item/edit-item-screen";

/** One item of their copy of a kit, in their own words (#1243). */
export default function EditKitItemRoute() {
	const { itemKey, kitId } = useLocalSearchParams<{
		itemKey: string;
		kitId: string;
	}>();
	return (
		<EditItemData itemKey={itemKey} kitId={kitId}>
			<EditItemScreen />
		</EditItemData>
	);
}
