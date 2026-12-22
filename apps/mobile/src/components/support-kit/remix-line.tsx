import { AppText } from "@/components/shared/app-text";
import {
	type KitCard,
	remixLine,
} from "@/components/support-kit/support-kit-model";

/** "Remixed from ‹kit› by ‹maker›", under a remix's maker wherever it shows. */
export function RemixLine({
	center = false,
	kit,
}: {
	center?: boolean;
	kit: Pick<KitCard, "remixOf">;
}) {
	const line = remixLine(kit);
	return line ? (
		<AppText center={center} color="subtle" variant="caption">
			{line}
		</AppText>
	) : null;
}
