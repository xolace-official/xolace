import { type Infer, type ObjectType, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	type MutationCtx,
	mutation,
	type QueryCtx,
} from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { rateLimiter } from "../lib/rateLimits";
import { hideKit } from "./hides";
import { installOf } from "./installItems";
import { linkByShareId, linkedKit } from "./links";
import { neverShared } from "./neverShared";
import { fileReport } from "./reportCases";
import { kitsEnabled } from "./switch";
import { appSurfaceValidator, reportReasonValidator } from "./validators";

/**
 * Reporting a kit from the app, and not seeing it again (#1247). From the web:
 * `./webReport.ts`. Its maker is never told who, or why.
 */

const refusalValidator = v.object({
	code: v.union(
		/** Kits are off, or it's their own or nothing they could have opened. */
		v.literal("closed"),
		v.literal("invalid"),
		v.literal("too_many")
	),
	ok: v.literal(false),
});
export type ReportRefusal = Infer<typeof refusalValidator>;

export const reportResultValidator = v.union(
	v.object({ ok: v.literal(true) }),
	refusalValidator
);

export const refused = (code: ReportRefusal["code"]): ReportRefusal => ({
	code,
	ok: false,
});

/** A kit someone reports, and the version of it they had in front of them. */
export interface Reported {
	kit: Doc<"kits">;
	versionId: Id<"kit_versions">;
}

/** A kit reported a moment after another report delisted it is still reported. */
const shownUntilNow = (kit: Doc<"kits"> | null): Reported | null =>
	kit?.shelf === "delisted" && kit.liveVersionId
		? { kit, versionId: kit.liveVersionId }
		: null;

/** The kit behind a link, unless its maker closed it. */
export async function reportedByLink(
	ctx: QueryCtx,
	shareId: string
): Promise<Reported | null> {
	const linked = await linkedKit(ctx, shareId);
	if (linked) {
		return { kit: linked.kit, versionId: linked.version._id };
	}
	const link = await linkByShareId(ctx, shareId);
	return link && link.closedAt === undefined
		? shownUntilNow(await ctx.db.get("kits", link.kitId))
		: null;
}

/** The kit they could have opened by this id: their copy's, or the shelf's. */
async function reportedById(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	kitId: string
): Promise<Reported | null> {
	const id = ctx.db.normalizeId("kits", kitId);
	const kit = id ? await ctx.db.get("kits", id) : null;
	if (!kit || neverShared(kit) || kit.shelf === "taken_down") {
		return null;
	}
	const install = await installOf(ctx, profileId, kit._id);
	if (install) {
		return { kit, versionId: install.versionId };
	}
	return kit.shelf === "listed" && kit.liveVersionId
		? { kit, versionId: kit.liveVersionId }
		: shownUntilNow(kit);
}

/** The kit someone in the app has in front of them. */
export const kitArgs = {
	kitId: v.optional(v.string()),
	/** On a page a link opened. */
	shareId: v.optional(v.string()),
};
export type KitAt = ObjectType<typeof kitArgs>;

/** The kit someone in the app means, unless it's their own. */
export async function theirKit(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	{ kitId, shareId }: KitAt
): Promise<Reported | null> {
	const byId =
		kitId === undefined ? null : await reportedById(ctx, profileId, kitId);
	const found =
		byId ?? (shareId === undefined ? null : await reportedByLink(ctx, shareId));
	return found && found.kit.makerUserId !== profileId ? found : null;
}

/** Reports a kit. `spam` goes with `something_else` alone. */
export const send = mutation({
	args: {
		...kitArgs,
		reason: reportReasonValidator,
		spam: v.optional(v.literal(true)),
		surface: appSurfaceValidator,
	},
	handler: async (ctx, { reason, spam, surface, ...at }) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return refused("closed");
		}
		if (spam && reason !== "something_else") {
			return refused("invalid");
		}
		if (!(await rateLimiter.limit(ctx, "kitReport", { key: profile._id })).ok) {
			return refused("too_many");
		}
		const found = await theirKit(ctx, profile._id, at);
		if (!found) {
			return refused("closed");
		}
		await fileReport(ctx, found.kit, {
			reason,
			reporterId: profile._id,
			spam,
			surface,
			versionId: found.versionId,
		});
		return { ok: true as const };
	},
	returns: reportResultValidator,
});

/** "Hide it from me": off the shelf for them alone (`./hides.ts`). */
export const hide = mutation({
	args: kitArgs,
	handler: async (ctx, at) => {
		const { profile } = await requireAuth(ctx);
		const found = kitsEnabled() ? await theirKit(ctx, profile._id, at) : null;
		if (!found) {
			return refused("closed");
		}
		await hideKit(ctx, profile._id, found.kit._id);
		return { ok: true as const };
	},
	returns: reportResultValidator,
});
