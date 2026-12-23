import type { Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { offShelfUnchecked } from "./links";
import { xolacerInGoodStanding } from "./standing";
import type { clientMakerValidator, remixOfValidator } from "./validators";

export type ClientMaker = Infer<typeof clientMakerValidator>;

/**
 * What a kit's maker shows as now: a Xolacer only while they're in good
 * standing, and like anyone else after. Nobody who became one since shows as one
 * on what they made before: that would name them.
 */
export async function makerTypeNow(
	ctx: QueryCtx,
	kit: Pick<Doc<"kits">, "makerType" | "makerUserId">
): Promise<ClientMaker["type"]> {
	const { makerType, makerUserId } = kit;
	return makerType === "xolacer" &&
		!(makerUserId && (await xolacerInGoodStanding(ctx, makerUserId)))
		? "user"
		: makerType;
}

/**
 * The maker as a viewer sees them on the version they have; with no `seen`, as
 * the shelf shows them. On words Xolace hasn't checked a person is their first
 * name and nothing more: a campus and "Xolacer" are for a reviewed kit (#1240).
 * "A former maker" isn't said to be a Xolacer, and a maker who stopped sharing
 * isn't told their own kit is by one.
 */
export async function clientMaker(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	version: Doc<"kit_versions">,
	seen?: {
		/** Something they're shown was never checked (`shownUnchecked`). */
		unchecked: boolean;
		viewerId: Id<"emotional_profiles">;
	}
): Promise<ClientMaker> {
	const { credit } = kit;
	const unchecked = seen?.unchecked === true || offShelfUnchecked(kit, version);
	const type =
		(unchecked || credit?.kind === "former") && kit.makerType === "xolacer"
			? "user"
			: await makerTypeNow(ctx, kit);
	const ownFormer =
		credit?.kind === "former" &&
		seen !== undefined &&
		kit.makerUserId === seen.viewerId;
	if (!credit || ownFormer) {
		return { type };
	}
	return credit.kind === "person" && unchecked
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
		? {
				original: {
					maker: await clientMaker(ctx, original, version),
					name: version.name,
				},
			}
		: {};
}
