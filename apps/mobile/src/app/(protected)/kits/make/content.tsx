import { useLocalSearchParams } from "expo-router";
import { ContentSheet } from "@/features/kits/make/item/content-sheet";
import { useContent } from "@/features/kits/make/item/use-content";
import { addableContent } from "@/features/kits/make/new-items";

/** An exercise, a Lantern read, a Xolacer's specialty or a piece of theirs to add. */
export default function MakeKitContentRoute() {
	const kind = addableContent(useLocalSearchParams<{ kind?: string }>().kind);
	return <ContentSheet kind={kind} {...useContent(kind)} />;
}
