import type { Infer } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import type {
	clientItemValidator,
	clientMakerValidator,
	clientNeedValidator,
	KitItem,
	kitCardValidator,
} from "./validators";

/**
 * What a client may see of a kit. Every client read builds its return here,
 * so the maker's id never leaves the server: only the credit snapshot does.
 */

export type ClientMaker = Infer<typeof clientMakerValidator>;
export type ClientNeed = Infer<typeof clientNeedValidator>;
export type KitCard = Infer<typeof kitCardValidator>;
export type ClientItem = Infer<typeof clientItemValidator>;

export function clientMaker(kit: Doc<"kits">): ClientMaker {
	return kit.credit
		? { credit: kit.credit, type: kit.makerType }
		: { type: kit.makerType };
}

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

export async function kitCard(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	version: Doc<"kit_versions">
): Promise<KitCard> {
	return {
		coverKey: version.coverKey,
		id: kit._id,
		itemKinds: version.items.map((i) => i.kind),
		maker: clientMaker(kit),
		name: version.name,
		needs: await clientNeeds(ctx, kit.needs),
	};
}
