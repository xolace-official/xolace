import type { Infer } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import type { clientMakerValidator, remixOfValidator } from "./validators";

export type ClientMaker = Infer<typeof clientMakerValidator>;

export function clientMaker(kit: Doc<"kits">): ClientMaker {
	return kit.credit
		? { credit: kit.credit, type: kit.makerType }
		: { type: kit.makerType };
}

/**
 * Whether a remix may name the kit it came from and its maker: only while that
 * kit is on the shelf, reviewed. Link-only, taken down, withdrawn or delisted,
 * its name must not reach anyone through a remix (#1194).
 */
const mayBeNamed = (original: Doc<"kits">): boolean =>
	original.shelf === "listed";

/**
 * The credit a remix shows, however much it changed (#1191): "Remixed from
 * ‹kit› by ‹maker›", or, with no `original`, "Remixed from a kit on Xolace".
 * Null for a kit that isn't a remix. The one reader of `remixOfKitId`: every
 * page and card asks here, so a state that hides a name is added here alone.
 */
export async function remixOf(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<Infer<typeof remixOfValidator> | null> {
	if (!kit.remixOfKitId) {
		return null;
	}
	const original = await ctx.db.get("kits", kit.remixOfKitId);
	const version =
		original?.liveVersionId && mayBeNamed(original)
			? await ctx.db.get("kit_versions", original.liveVersionId)
			: null;
	return original && version
		? { original: { maker: clientMaker(original), name: version.name } }
		: {};
}
