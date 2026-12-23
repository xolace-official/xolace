import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import { httpAction, internalQuery } from "../_generated/server";
import { contentAvailable } from "./content";
import { linkedKit } from "./links";
import { clientNeeds } from "./read";
import { clientMaker, remixOf } from "./remix";
import { kitsEnabled } from "./switch";
import {
	clientMakerValidator,
	plainActionValidator,
	remixOfValidator,
} from "./validators";

/**
 * What a kit's page on the web shows (#1241, #1194), read by `apps/web`'s
 * server with no one signed in. The `returns` below is the allow-list: anyone
 * with a link reads it, so a field added there is published.
 */

export const KIT_PAGE_PATH = "/kits/page";

/** How long a stopped or taken down kit's page may still show. */
const CACHE_CONTROL = "public, max-age=60";

/** An item as the app draws it, without its key or its content's. */
const webItemValidator = v.object({
	action: v.optional(plainActionValidator),
	howToTell: v.string(),
	kind: v.string(),
	name: v.string(),
	/** The maker's own words on it, reviewed with the version. */
	note: v.optional(v.string()),
	steps: v.array(v.string()),
	/** The content it opens is gone: draw it as a plain item marked unavailable. */
	unavailable: v.optional(v.literal(true)),
	whenToUse: v.string(),
});

const webPageValidator = v.union(
	v.object({ kind: v.literal("closed") }),
	/** Nothing else: nobody at Xolace has read its words, so the web never hosts them. */
	v.object({ kind: v.literal("link_only") }),
	v.object({
		kind: v.literal("shelf"),
		kit: v.object({
			coverKey: v.string(),
			forWhen: v.string(),
			items: v.array(webItemValidator),
			maker: clientMakerValidator,
			name: v.string(),
			/** The labels of the needs the team shows. */
			needs: v.array(v.string()),
			remixOf: v.optional(remixOfValidator),
		}),
	})
);

export const byShareId = internalQuery({
	args: { shareId: v.string() },
	handler: async (
		ctx,
		{ shareId }
	): Promise<Infer<typeof webPageValidator>> => {
		const linked = kitsEnabled() ? await linkedKit(ctx, shareId) : null;
		if (!linked) {
			return { kind: "closed" };
		}
		const { kit, version } = linked;
		if (kit.shelf !== "listed") {
			return { kind: "link_only" };
		}
		const items: Infer<typeof webItemValidator>[] = [];
		for (const item of version.items) {
			items.push({
				howToTell: item.howToTell,
				kind: item.kind,
				name: item.name,
				steps: item.steps,
				whenToUse: item.whenToUse,
				...(item.note ? { note: item.note } : {}),
				...(item.kind === "plain" && item.action
					? { action: item.action }
					: {}),
				...((await contentAvailable(ctx, item))
					? {}
					: { unavailable: true as const }),
			});
		}
		const needs = await clientNeeds(ctx, kit.needs);
		const remix = await remixOf(ctx, kit);
		return {
			kind: "shelf",
			kit: {
				coverKey: version.coverKey,
				forWhen: version.forWhen,
				items,
				maker: await clientMaker(ctx, kit, version),
				name: version.name,
				needs: needs.map((need) => need.label),
				...(remix ? { remixOf: remix } : {}),
			},
		};
	},
	returns: webPageValidator,
});

/**
 * `GET /kits/page?id=<share id>`: always 200, cached for a minute. A link
 * that opens nothing, whatever the reason or none, answers the same bytes.
 */
export const kitWebPage = httpAction(async (ctx, request) => {
	const page = await ctx.runQuery(internal.kits.webPage.byShareId, {
		shareId: new URL(request.url).searchParams.get("id") ?? "",
	});
	return new Response(JSON.stringify(page), {
		headers: {
			"Cache-Control": CACHE_CONTROL,
			"Content-Type": "application/json",
		},
	});
});
