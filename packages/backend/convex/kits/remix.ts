import type { Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import type { clientMakerValidator, remixOfValidator } from "./validators";

export type ClientMaker = Infer<typeof clientMakerValidator>;

/**
 * The maker as `viewerId` sees them. Off the shelf a person is their first name
 * and nothing more: a campus and "Xolacer" are for a reviewed kit (#1240). A
 * maker who stopped sharing isn't told their own kit is by "a former maker".
 */
export function clientMaker(
	kit: Doc<"kits">,
	viewerId?: Id<"emotional_profiles">
): ClientMaker {
	const { credit } = kit;
	const type =
		kit.shelf === "none" && kit.makerType === "xolacer"
			? "user"
			: kit.makerType;
	const ownFormer =
		credit?.kind === "former" &&
		viewerId !== undefined &&
		kit.makerUserId === viewerId;
	if (!credit || ownFormer) {
		return { type };
	}
	return credit.kind === "person" && kit.shelf === "none"
		? { credit: { firstName: credit.firstName, kind: "person" }, type }
		: { credit, type };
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
