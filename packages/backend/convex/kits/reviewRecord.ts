import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { contactLeakIn, urlIn } from "../lib/contactPatterns";
import { decidedOn } from "./reviews";
import type { KitItem } from "./validators";

/**
 * What staff keep of a version they decided on once its maker's data goes
 * (#1245): the kit's name and "for when", and each item's name, action, steps
 * and "when to use", so the decision can still be read. The maker's notes, "how
 * to tell" and who they'd reach out to go.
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

/** Words that stay as they are, unless they hold a contact or a link, or name someone. */
function scrubbed(words: string, namesPerson: boolean): string {
	return words && (namesPerson || contactLeakIn(words) || urlIn(words))
		? TAKEN_OUT
		: words;
}

function strippedItem(item: KitItem, versionNamesPerson: boolean): KitItem {
	const namesPerson =
		versionNamesPerson || item.keptFlags?.includes("names_person") === true;
	const kept = {
		...item,
		howToTell: "",
		name: scrubbed(item.name, namesPerson),
		steps: item.steps.map((step) => scrubbed(step, namesPerson)),
		whenToUse: scrubbed(item.whenToUse, namesPerson),
	};
	kept.note = undefined;
	if (kept.kind === "plain" && kept.action?.kind === "reach_out") {
		// The slot is the maker's own words for who to reach.
		return { ...kept, action: { kind: "reach_out", slot: TAKEN_OUT } };
	}
	return kept;
}

/**
 * Takes the personal parts out of a kept version; false when they're out
 * already. In a version (`namesPerson`) or item flagged for naming someone, all
 * of its words go: nothing says which ones do.
 */
export async function stripVersion(
	ctx: MutationCtx,
	version: Doc<"kit_versions">,
	namesPerson: boolean
): Promise<boolean> {
	const kept = {
		forWhen: scrubbed(version.forWhen, namesPerson),
		items: version.items.map((item) => strippedItem(item, namesPerson)),
		name: scrubbed(version.name, namesPerson),
	};
	const { forWhen, items, name } = version;
	if (JSON.stringify(kept) === JSON.stringify({ forWhen, items, name })) {
		return false;
	}
	await ctx.db.patch("kit_versions", version._id, kept);
	return true;
}
