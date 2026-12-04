import { SectionsData } from "@/features/pieces/sections/sections-data";
import { SectionsSheet } from "@/features/pieces/sections/sections-sheet";

/** The Sections sheet over the composer (#1001). */
export default function PieceSectionsRoute() {
	return (
		<SectionsData>
			<SectionsSheet />
		</SectionsData>
	);
}
