import type { Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { linkOnlyTo } from "./links";
import { clientMaker, remixOf } from "./remix";
import type {
	clientItemValidator,
	clientNeedValidator,
	KitItem,
	kitCardValidator,
} from "./validators";

/**
 * What a client may see of a kit. Every client read builds its return here,
 * so the maker's id never leaves the server: only the credit snapshot does.
 */

export type ClientNeed = Infer<typeof clientNeedValidator>;
export type KitCard = Infer<typeof kitCardValidator>;
export type ClientItem = Infer<typeof clientItemValidator>;

/**
 * The kit's needs as active, curated labels; a retired or unknown slug drops out.
 * Read from the kit, never its version: the team re-tags needs without a new
 * version (#1237).
 */
export async function clientNeeds(
	ctx: QueryCtx,
	slugs: readonly string[]
): Promise<ClientNeed[]> {
	const needs: ClientNeed[] = [];
	for (const slug of slugs) {
		const need = await ctx.db
			.query("kit_needs")
			.withIndex("by_slug", (q) => q.eq("slug", slug))
			.first();
		if (need?.active) {
			needs.push({ label: need.label, slug: need.slug });
		}
	}
	return needs;
}

export function clientItem(item: KitItem): ClientItem {
	const base = {
		howToTell: item.howToTell,
		itemKey: item.itemKey,
		kind: item.kind,
		name: item.name,
		steps: item.steps,
		whenToUse: item.whenToUse,
		...(item.note ? { note: item.note } : {}),
	};
	if (item.kind === "plain") {
		return item.action ? { ...base, action: item.action } : base;
	}
	return "contentKey" in item ? { ...base, contentKey: item.contentKey } : base;
}

/** A kit on the shelf with a live version, or null. */
export async function listedKit(
	ctx: QueryCtx,
	kit: Doc<"kits"> | null
): Promise<{ kit: Doc<"kits">; version: Doc<"kit_versions"> } | null> {
	if (!kit?.liveVersionId || kit.shelf !== "listed") {
		return null;
	}
	const version = await ctx.db.get("kit_versions", kit.liveVersionId);
	return version ? { kit, version } : null;
}

/** A kit of theirs that's off the shelf, in its live version, or null (#1240). */
export async function ownKit(
	ctx: QueryCtx,
	kit: Doc<"kits"> | null,
	profileId: Id<"emotional_profiles">
): Promise<{ kit: Doc<"kits">; version: Doc<"kit_versions"> } | null> {
	if (
		!(kit?.liveVersionId && kit.shelf === "none") ||
		kit.makerUserId !== profileId
	) {
		return null;
	}
	const version = await ctx.db.get("kit_versions", kit.liveVersionId);
	return version ? { kit, version } : null;
}

export async function kitCard(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	version: Doc<"kit_versions">,
	/** Whose list it's in; a shelf card is the same for everyone. */
	viewerId?: Id<"emotional_profiles">
): Promise<KitCard> {
	const remix = await remixOf(ctx, kit);
	return {
		coverKey: version.coverKey,
		id: kit._id,
		itemKinds: version.items.map((i) => i.kind),
		...(viewerId && linkOnlyTo(kit, viewerId)
			? { linkOnly: true as const }
			: {}),
		maker: clientMaker(kit, viewerId),
		name: version.name,
		needs: await clientNeeds(ctx, kit.needs),
		...(remix ? { remixOf: remix } : {}),
	};
}
