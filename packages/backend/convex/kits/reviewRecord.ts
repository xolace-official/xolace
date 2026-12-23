import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { contactLeakIn } from "../lib/contactPatterns";
import { decidedOn } from "./reviews";
import type { KitItem } from "./validators";

/**
 * What staff keep of a version they decided on once its maker's data goes
 * (#1245): the kit's name and "for when", and each item's name and action, so
 * the decision can still be read. The rest of what the maker wrote goes.
 */

/** What stands where words were taken out: staff see there were some. */
export const TAKEN_OUT = "(removed)";

/** The versions of a kit staff decided on, each with whether they said it names a person. */
export async function decidedVersions(
	ctx: QueryCtx,
	kitId: Id<"kits">
): Promise<Map<Id<"kit_versions">, boolean>> {
	const decided = new Map<Id<"kit_versions">, boolean>();
	for await (const { reason, versionId } of decidedOn(ctx, kitId)) {
		decided.set(
			versionId,
			decided.get(versionId) === true || reason === "names_person"
		);
	}
	return decided;
}

function strippedItem(item: KitItem, name: string): KitItem {
	const kept = { ...item, howToTell: "", name, steps: [], whenToUse: "" };
	kept.note = undefined;
	if (kept.kind === "plain" && kept.action?.kind === "reach_out") {
		// The slot is the maker's own words for who to reach.
		return { ...kept, action: { kind: "reach_out", slot: TAKEN_OUT } };
	}
	return kept;
}

/**
 * Takes the personal parts out of a kept version; false when they're out
 * already. A title goes too when it holds a contact, or anywhere in a version
 * (`namesPerson`) or item flagged for naming someone: nothing says which words do.
 */
export async function stripVersion(
	ctx: MutationCtx,
	version: Doc<"kit_versions">,
	namesPerson: boolean
): Promise<boolean> {
	const title = (words: string, flagged = false) =>
		namesPerson || flagged || contactLeakIn(words) ? TAKEN_OUT : words;
	const kept = {
		forWhen: title(version.forWhen),
		items: version.items.map((item) =>
			strippedItem(
				item,
				title(item.name, item.keptFlags?.includes("names_person"))
			)
		),
		name: title(version.name),
	};
	const { forWhen, items, name } = version;
	if (JSON.stringify(kept) === JSON.stringify({ forWhen, items, name })) {
		return false;
	}
	await ctx.db.patch("kit_versions", version._id, kept);
	return true;
}
