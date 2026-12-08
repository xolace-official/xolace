import type { Id } from "@xolace/backend/dataModel";
import { useLocalSearchParams } from "expo-router";
import { SectionsData } from "@/features/pieces/sections/sections-data";
import { SectionsSheet } from "@/features/pieces/sections/sections-sheet";
import { TwigWords } from "@/features/pieces/words-store";

/** The Sections sheet over the composer (#1001), on a Kindling twig's words with `?twig=` (#1010). */
export default function PieceSectionsRoute() {
	const { twig } = useLocalSearchParams<{ twig?: string }>();
	return (
		<TwigWords twig={twig as Id<"path_steps"> | undefined}>
			<SectionsData>
				<SectionsSheet />
			</SectionsData>
		</TwigWords>
	);
}
