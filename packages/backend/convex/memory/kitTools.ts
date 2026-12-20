import type { Doc } from "../_generated/dataModel";

/**
 * Kit tools (#1189) live on the kit's own surfaces: the kit page, Your kits and
 * `markUsed`. Every other memory reader leaves them out: Talk, the tool sheet,
 * the profile, extraction's known items and its merges, What Xolace remembers
 * and the admin view, so kit text never becomes a fact about the person. #1250
 * brings them into Talk and the tool sheet: this is the one place to change.
 */
export const isKitTool = (item: Pick<Doc<"memory_items">, "source">) =>
	item.source.kind === "kit";

/** Kit tools a read may pass over: 50 kits of up to 8 items. */
const KIT_TOOLS_SCANNED = 400;

/**
 * The first `take` rows that aren't kit tools. Kit tools are skipped before the
 * limit, so a person's kits never crowd out their own items; the scan still
 * stops past what their kits could hold.
 */
export async function takeWithoutKitTools(
	rows: AsyncIterable<Doc<"memory_items">>,
	take: number
): Promise<Doc<"memory_items">[]> {
	const kept: Doc<"memory_items">[] = [];
	let scanned = 0;
	for await (const row of rows) {
		scanned += 1;
		if (kept.length === take || scanned > take + KIT_TOOLS_SCANNED) {
			break;
		}
		if (!isKitTool(row)) {
			kept.push(row);
		}
	}
	return kept;
}
