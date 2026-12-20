import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../_generated/server";
import { awardAchievement } from "../achievements/award";
import { requireAuth } from "../lib/auth";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { KIT_TIMER_MINUTES } from "../lib/shared";
import {
	filledPerson,
	memoryAccess,
	memorySetting,
	toldPeople,
} from "../memory/gate";
import { addKitTool } from "../memory/tools";
import { captureKit, kitSourceOf } from "./analytics";
import { theirInstalledItem } from "./installItems";
import { listedKit } from "./read";
import { kitsEnabled } from "./switch";
import {
	type InstallItem,
	installSourceValidator,
	reachOutFillValidator,
} from "./validators";

const closed = { code: "closed" as const, ok: false as const };
const unavailable = { code: "unavailable" as const, ok: false as const };
const done = { ok: true as const };

/** Their installed copy of a kit, if they have one: at most one per kit. */
export function installOf(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	kitId: Id<"kits">
) {
	return ctx.db
		.query("kit_installs")
		.withIndex("by_emotionalProfileId_and_kitId", (q) =>
			q.eq("emotionalProfileId", profileId).eq("kitId", kitId)
		)
		.first();
}

/**
 * Add a kit (#1190): one tap, all items. Each kit item becomes a confirmed
 * tool (`source: kit`), and the install record keeps which item became which
 * tool chain. Adding a kit they already have returns that copy (`existing`).
 * Refused with `closed` when kits are switched off or the kit isn't on the
 * shelf; a link-only kit by its share id joins with #1240.
 */
export const add = mutation({
	args: { kitId: v.string(), source: installSourceValidator },
	handler: async (ctx, { kitId, source }) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return closed;
		}
		const id = ctx.db.normalizeId("kits", kitId);
		const kit = id ? await ctx.db.get("kits", id) : null;
		const existing = kit ? await installOf(ctx, profile._id, kit._id) : null;
		if (existing) {
			return { existing: true, installId: existing._id, ok: true as const };
		}
		const listed = await listedKit(ctx, kit);
		if (!listed) {
			return closed;
		}
		const { version } = listed;
		const now = Date.now();
		const installId = await ctx.db.insert("kit_installs", {
			createdAt: now,
			emotionalProfileId: profile._id,
			items: [],
			kitId: listed.kit._id,
			source,
			version: version.number,
			versionId: version._id,
		});
		const access = {
			...(await memorySetting(ctx, profile._id)),
			profileId: profile._id,
		};
		const items: InstallItem[] = [];
		for (const item of version.items) {
			const toolId = await addKitTool(
				ctx,
				access,
				{ installId, kitId: listed.kit._id, version: version.number },
				item
			);
			items.push({ itemKey: item.itemKey, toolId, version: version.number });
		}
		await ctx.db.patch("kit_installs", installId, { items });
		await awardAchievement(ctx, profile._id, "first-kit", now);
		// The maker's own copy sends nothing (#1223).
		if (listed.kit.makerUserId !== profile._id) {
			await captureKit(ctx, "kit_installed", profile._id, {
				install_source: source,
				item_count: items.length,
				kit_source: kitSourceOf(listed.kit),
				maker_type: listed.kit.makerType,
			});
		}
		return { existing: false, installId, ok: true as const };
	},
	returns: v.union(
		v.object({
			existing: v.boolean(),
			installId: v.id("kit_installs"),
			ok: v.literal(true),
		}),
		v.object({ code: v.literal("closed"), ok: v.literal(false) })
	),
});

/**
 * What an item change answers: `closed` when kits are off or the copy or item
 * is gone, `unavailable` when the item can't take that change.
 */
const itemChangeResult = v.union(
	v.object({ ok: v.literal(true) }),
	v.object({
		code: v.union(v.literal("closed"), v.literal("unavailable")),
		ok: v.literal(false),
	})
);

/** The item's entry replaced, the rest of their copy as it was. */
async function patchEntry(
	ctx: MutationCtx,
	install: Doc<"kit_installs">,
	entry: InstallItem
) {
	await ctx.db.patch("kit_installs", install._id, {
		items: install.items.map((i) => (i.itemKey === entry.itemKey ? entry : i)),
	});
}

const isTimerMinutes = (minutes: number) =>
	Number.isInteger(minutes) &&
	minutes >= KIT_TIMER_MINUTES.min &&
	minutes <= KIT_TIMER_MINUTES.max;

/**
 * Their own minutes for a timer item (#1190). Kept on their copy, never the
 * maker's version, so an update leaves them theirs.
 */
export const setTimer = mutation({
	args: {
		installId: v.id("kit_installs"),
		itemKey: v.string(),
		minutes: v.number(),
	},
	handler: async (ctx, { installId, itemKey, minutes }) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return closed;
		}
		const found = await theirInstalledItem(
			ctx,
			profile._id,
			installId,
			itemKey
		);
		if (!found) {
			return closed;
		}
		const { entry, install, item } = found;
		if (
			!(
				item.kind === "plain" &&
				item.action?.kind === "timer" &&
				isTimerMinutes(minutes)
			)
		) {
			return unavailable;
		}
		await patchEntry(ctx, install, { ...entry, timerMinutes: minutes });
		return done;
	},
	returns: itemChangeResult,
});

/**
 * Fill or change a reach out slot (#1190): from one of their own people (a
 * told `person` memory item, by id), or a phone contact, which stays on the
 * phone: the server keeps only "filled on a device". A person needs personal
 * memory on.
 */
export const setReachOut = mutation({
	args: {
		fill: reachOutFillValidator,
		installId: v.id("kit_installs"),
		itemKey: v.string(),
	},
	handler: async (ctx, { fill, installId, itemKey }) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return closed;
		}
		const found = await theirInstalledItem(
			ctx,
			profile._id,
			installId,
			itemKey
		);
		if (!found) {
			return closed;
		}
		const { entry, install, item } = found;
		if (!(item.kind === "plain" && item.action?.kind === "reach_out")) {
			return unavailable;
		}
		if ("onDevice" in fill) {
			await patchEntry(ctx, install, { ...entry, reachOut: fill });
			return done;
		}
		const access = await memoryAccess(ctx, profile._id, "rememberScreen");
		const person = await filledPerson(
			ctx,
			access,
			fill.personItemId,
			Date.now()
		);
		if (!person) {
			return unavailable;
		}
		await patchEntry(ctx, install, {
			...entry,
			reachOut: { personItemId: person._id },
		});
		return done;
	},
	returns: itemChangeResult,
});

/**
 * Who they can fill a reach out slot from: their own people, none with
 * personal memory off (then only phone contacts are offered). `null` when kits
 * are switched off.
 */
export const people = query({
	args: { now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return null;
		}
		const access = await memoryAccess(ctx, profile._id, "rememberScreen");
		const told = await toldPeople(ctx, access, clientNow(args.now));
		return {
			people: told.map((p) => ({ id: p._id, name: p.text })),
			personalMemory: access.personalMemory,
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			people: v.array(v.object({ id: v.id("memory_items"), name: v.string() })),
			personalMemory: v.boolean(),
		})
	),
});
