import type { Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { shownUnchecked } from "./installItems";
import { itemTakenDown } from "./links";
import { clientMaker, remixOf } from "./remix";
import type {
	clientItemValidator,
	clientNeedValidator,
	KitItem,
	kitCardValidator,
} from "./validators";

/**
 * What a client may see of a kit. Every client read builds its return here,
 * so the maker's id never leaves the server: only the credit snapshot does. The
 * one exception is `./page.ts`, for a vouched Xolacer's public profile.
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

/** A kit on the shelf with a live version that opens something, or null. */
export async function listedKit(
	ctx: QueryCtx,
	kit: Doc<"kits"> | null
): Promise<{ kit: Doc<"kits">; version: Doc<"kit_versions"> } | null> {
	if (!kit?.liveVersionId || kit.shelf !== "listed" || kit.nothingLeft) {
		return null;
	}
	const version = await ctx.db.get("kit_versions", kit.liveVersionId);
	return version ? { kit, version } : null;
}

/**
 * A kit of theirs they may still change, in the version they last saved, or
 * null (#1240): off the shelf that's its live one, on it or delisted the one that
 * waits to be reviewed (#1245, #1247), if they saved any since.
 */
export async function ownKit(
	ctx: QueryCtx,
	kit: Doc<"kits"> | null,
	profileId: Id<"emotional_profiles">
): Promise<{ kit: Doc<"kits">; version: Doc<"kit_versions"> } | null> {
	const theirs =
		kit?.makerUserId === profileId && (kit.shelf === "none" || keepsLive(kit));
	const version = theirs ? await savedVersion(ctx, kit) : null;
	return kit && version ? { kit, version } : null;
}

/**
 * Whether `liveVersionId` is what others have, so what its maker saves waits
 * beside it for a review: on the shelf, or delisted.
 */
export const keepsLive = ({ shelf }: Pick<Doc<"kits">, "shelf">): boolean =>
	shelf === "listed" || shelf === "delisted";

/** The version of a kit its maker last saved: what they see and edit. */
export async function savedVersion(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<Doc<"kit_versions"> | null> {
	const id = kit.pendingVersionId ?? kit.liveVersionId;
	return id ? await ctx.db.get("kit_versions", id) : null;
}

export async function kitCard(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	version: Doc<"kit_versions">,
	/** Whose list it's in, and their copy; a shelf card is the same for everyone. */
	viewer?: { id: Id<"emotional_profiles">; install: Doc<"kit_installs"> | null }
): Promise<KitCard> {
	const unchecked =
		viewer !== undefined &&
		(await shownUnchecked(
			ctx,
			{ install: viewer.install, kit, version },
			viewer.id
		));
	const remix = await remixOf(ctx, kit);
	return {
		coverKey: version.coverKey,
		id: kit._id,
		itemKinds: version.items
			.filter(({ itemKey }) => !itemTakenDown(kit, itemKey))
			.map((i) => i.kind),
		...(unchecked ? { linkOnly: true as const } : {}),
		maker: await clientMaker(
			ctx,
			kit,
			version,
			viewer && { unchecked, viewerId: viewer.id }
		),
		name: version.name,
		needs: await clientNeeds(ctx, kit.needs),
		...(remix ? { remixOf: remix } : {}),
	};
}
