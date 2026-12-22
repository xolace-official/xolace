import type { Id } from "@xolace/backend/dataModel";
import { useLocalSearchParams } from "expo-router";
import { SectionsData } from "@/features/pieces/sections/sections-data";
import { SectionsSheet } from "@/features/pieces/sections/sections-sheet";
import { SlotWords } from "@/features/pieces/words-store";

/** The Sections sheet over the composer (#1001), on a Kindling twig's words with `?twig=` (#1010) or a kit's with `?kit=` (#1239). */
export default function PieceSectionsRoute() {
	const { kit, twig } = useLocalSearchParams<{
		kit?: string;
		twig?: string;
	}>();
	return (
		<SlotWords kit={kit} twig={twig as Id<"path_steps"> | undefined}>
			<SectionsData>
				<SectionsSheet />
			</SectionsData>
		</SlotWords>
	);
}
