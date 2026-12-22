import { useLocalSearchParams } from "expo-router";
import { ItemSheet } from "@/features/kits/make/item/item-sheet";

/** A new step of their own, or with `key`, an item's words to change. */
export default function MakeKitItemRoute() {
	const { key } = useLocalSearchParams<{ key?: string }>();
	return <ItemSheet itemKey={key} />;
}
