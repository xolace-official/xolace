import { v } from "convex/values";
import { internal } from "../_generated/api";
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
	ownToolOnChain,
	toldPeople,
} from "../memory/gate";
import { addKitTool } from "../memory/tools";
import { captureKit, daysInstalledBand, kitSourceOf } from "./analytics";
import { deleteUnsharedKit } from "./erasure";
import {
	closed,
	done,
	installOf,
	isDeviceKey,
	itemChangeResult,
	KEPT_FOR_COPIES,
	makersItem,
	refused,
	theirInstalledItem,
	unavailable,
} from "./installItems";
import { itemTakenDown, linkedKit, linkOnlyTo, mayAddBack } from "./links";
import { isBlocked } from "./makerBlocks";
import { keepMakerTools, takeMakerTools } from "./ownTools";
import { purgeInstall, purgeItem } from "./purge";
import { clientItem, listedKit, ownKit } from "./read";
import { kitsEnabled } from "./switch";
import {
	changesTo,
	moveTo,
	newerVersion,
	restoredFrom,
	takeMakersWords,
	theirCopy,
} from "./updates";
import {
	clientItemValidator,
	type InstallItem,
	type InstallSource,
	installSourceValidator,
	reachOutFillValidator,
} from "./validators";

/** A kit Xolace hasn't checked: they haven't said yes to it yet (#1240). */
const needsAcknowledgement = {
	code: "needs_acknowledgement" as const,
	ok: false as const,
};

/** An item change that can take words Xolace hasn't checked, so it can ask first. */
const takesUncheckedResult = v.union(
	v.object({ ok: v.literal(true) }),
	v.object({
		code: v.union(
			v.literal("closed"),
			v.literal("needs_acknowledgement"),
			v.literal("unavailable")
		),
		ok: v.literal(false),
	})
);

/**
 * Makes a version of a kit theirs: the install record, and each item as a
 * confirmed tool. The one way an installed kit starts, whether they added it
 * or made it (`./make.ts`). An item in `own` was drafted from a tool the maker
 * already has: the record points at that one, and no copy is made.
 */
export async function installVersion(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	from: {
		/** Tools of the maker's own that are gone, by item key: a kit tool each. */
		gone?: ReadonlyMap<string, Id<"memory_items">>;
		/** One made just now has nothing taken down. */
		kit: Pick<Doc<"kits">, "_id" | "itemsTakenDown">;
		/** The share link they came by. */
		linkId?: Id<"kit_links">;
		now: number;
		/** The maker's own tool chains, by item key. */
		own?: ReadonlyMap<string, Id<"memory_items">>;
		/** Unset on the maker's own copy, which they never added, and when unknown. */
		source?: InstallSource;
		version: Pick<Doc<"kit_versions">, "_id" | "items" | "number">;
	}
): Promise<{ installId: Id<"kit_installs">; items: InstallItem[] }> {
	const { gone, kit, linkId, now, own, source, version } = from;
	const installId = await ctx.db.insert("kit_installs", {
		createdAt: now,
		emotionalProfileId: profileId,
		items: [],
		kitId: kit._id,
		...(linkId ? { linkId } : {}),
		...(source ? { source } : {}),
		version: version.number,
		versionId: version._id,
	});
	const items: InstallItem[] = [];
	for (const item of version.items) {
		// Its maker may add a delisted kit back before they've saved it without this one.
		if (itemTakenDown(kit, item.itemKey)) {
			continue;
		}
		const theirs = own?.get(item.itemKey);
		if (theirs) {
			items.push({
				itemKey: item.itemKey,
				own: true,
				toolId: theirs,
				version: version.number,
			});
			continue;
		}
		const toolId = await addKitTool(
			ctx,
			{ profileId },
			{ installId, kitId: kit._id, version: version.number },
			item
		);
		const goneToolId = gone?.get(item.itemKey);
		items.push({
			itemKey: item.itemKey,
			...(goneToolId ? { goneToolId } : {}),
			toolId,
			version: version.number,
		});
	}
	await ctx.db.patch("kit_installs", installId, { items });
	return { installId, items };
}

/**
 * The app's word for how an add came in, when it can be true: `shelf` came by no
 * link, and every other source by one. Otherwise unknown, never a guess, and
 * the add still goes through (#1242).
 */
const possibleSource = (
	source: InstallSource | undefined,
	byLink: boolean
): InstallSource | undefined =>
	source !== undefined && (source === "shelf") !== byLink ? source : undefined;

/**
 * Add a kit (#1190): one tap, all items. Each kit item becomes a confirmed
 * tool (`source: kit`), and the install record keeps which item became which
 * tool chain. Adding a kit they already have returns that copy (`existing`),
 * its words as they are; by another link, what they add back from then on
 * comes from what that link opens (`versionForHolder`).
 * By `kitId`, a kit on the shelf or one they made; by `shareId`, whatever its
 * link opens (#1240). Their own comes as they last saved it. A maker adding their own back gets the tools it stood for
 * again, not copies. A kit Xolace hasn't checked is added only with
 * `acknowledgedUnreviewed`, each time: else `needs_acknowledgement`. Refused
 * with `closed` when kits are switched off or neither opens a kit, and with
 * `blocked` when they blocked its maker (#1253).
 */
export const add = mutation({
	args: {
		acknowledgedUnreviewed: v.optional(v.boolean()),
		kitId: v.optional(v.string()),
		shareId: v.optional(v.string()),
		source: v.optional(installSourceValidator),
	},
	handler: async (ctx, { acknowledgedUnreviewed, kitId, shareId, ...sent }) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return closed;
		}
		const linked = shareId === undefined ? null : await linkedKit(ctx, shareId);
		const id =
			shareId === undefined && kitId ? ctx.db.normalizeId("kits", kitId) : null;
		const kit = linked?.kit ?? (id ? await ctx.db.get("kits", id) : null);
		const existing = kit ? await installOf(ctx, profile._id, kit._id) : null;
		if (existing) {
			if (linked && existing.linkId !== linked.linkId) {
				await ctx.db.patch("kit_installs", existing._id, {
					linkId: linked.linkId,
				});
			}
			return { existing: true, installId: existing._id, ok: true as const };
		}
		// A maker gets what they last saved, however they came.
		const listed =
			(await ownKit(ctx, kit, profile._id)) ??
			linked ??
			(await listedKit(ctx, kit));
		if (!listed) {
			return closed;
		}
		if (await isBlocked(ctx, profile._id, listed.kit)) {
			return refused("blocked");
		}
		if (
			linkOnlyTo(listed.kit, listed.version, profile._id) &&
			!acknowledgedUnreviewed
		) {
			return needsAcknowledgement;
		}
		const source = possibleSource(sent.source, linked !== null);
		const now = Date.now();
		const { installId, items } = await installVersion(ctx, profile._id, {
			...listed,
			...(listed.kit.makerUserId === profile._id
				? await takeMakerTools(ctx, listed.kit, profile._id, now)
				: {}),
			now,
			source,
		});
		await awardAchievement(ctx, profile._id, "first-kit", now);
		// The maker's own copy sends nothing (#1223) and counts for nothing.
		if (listed.kit.makerUserId !== profile._id) {
			await ctx.scheduler.runAfter(0, internal.kits.stats.countAdded, {
				kitId: listed.kit._id,
			});
			await captureKit(ctx, "kit_installed", profile._id, {
				...(source ? { install_source: source } : {}),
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
		v.object({
			code: v.union(
				v.literal("blocked"),
				v.literal("closed"),
				v.literal("needs_acknowledgement")
			),
			ok: v.literal(false),
		})
	),
});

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
 * "Don't suggest from this kit" and back (#1251). It stops only what Xolace
 * offers unasked: the kit still opens, and Talk still finds it when asked.
 */
export const setOffers = mutation({
	args: { installId: v.id("kit_installs"), on: v.boolean() },
	handler: async (ctx, { installId, on }) => {
		const { profile } = await requireAuth(ctx);
		const install = kitsEnabled()
			? await ctx.db.get("kit_installs", installId)
			: null;
		if (install?.emotionalProfileId !== profile._id) {
			return closed;
		}
		await ctx.db.patch("kit_installs", installId, {
			offersOff: on ? undefined : true,
		});
		return done;
	},
	returns: itemChangeResult,
});

/**
 * Fill or change a reach out slot (#1190): from one of their own people (a
 * told `person` memory item, by id), or a phone contact, which stays on the
 * phone: the server keeps only "filled on a device" and that install's
 * random key. A person needs personal memory on.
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
			if (fill.deviceKey !== undefined && !isDeviceKey(fill.deviceKey)) {
				return unavailable;
			}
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

/**
 * Remove from my kits (#1190): their copy leaves Your kits at once, and the
 * purge (`./purge.ts`) takes every version of its tool chains and all Xolace
 * learned from them, so adding it again starts fresh. The "first kit" achievement
 * stays. Sends `kit_uninstalled` (not for the maker's own copy). `closed` when
 * the copy isn't theirs. A kit they made and never shared goes with their copy:
 * no one else has it. Works with kits switched off: removing is a clean way
 * out, never a way in.
 */
export const uninstall = mutation({
	args: { installId: v.id("kit_installs") },
	handler: async (ctx, { installId }) => {
		const { profile } = await requireAuth(ctx);
		const install = await ctx.db.get("kit_installs", installId);
		if (!install || install.emotionalProfileId !== profile._id) {
			return closed;
		}
		const kit = await ctx.db.get("kits", install.kitId);
		await purgeInstall(ctx, install);
		if (
			kit?.makerUserId === profile._id &&
			!(await deleteUnsharedKit(ctx, kit))
		) {
			await keepMakerTools(ctx, install);
		}
		if (kit && kit.makerUserId !== profile._id) {
			await captureKit(ctx, "kit_uninstalled", profile._id, {
				days_installed: daysInstalledBand(Date.now() - install.createdAt),
				kit_source: kitSourceOf(kit),
				maker_type: kit.makerType,
			});
		}
		return done;
	},
	returns: v.union(
		v.object({ ok: v.literal(true) }),
		v.object({ code: v.literal("closed"), ok: v.literal(false) })
	),
});

/**
 * Remove one item from their copy (#1190): it stops being their tool, and the
 * purge takes its tool chain and what Xolace learned from it, as uninstall does
 * for the whole kit. The entry stays, marked removed, so an update leaves it
 * removed; `restoreItem` adds it back. Works with kits switched off, as
 * uninstall does.
 */
export const removeItem = mutation({
	args: { installId: v.id("kit_installs"), itemKey: v.string() },
	handler: async (ctx, { installId, itemKey }) => {
		const { profile } = await requireAuth(ctx);
		const found = await theirInstalledItem(
			ctx,
			profile._id,
			installId,
			itemKey
		);
		if (!found) {
			return closed;
		}
		await purgeItem(ctx, found.install, found.entry);
		return done;
	},
	returns: itemChangeResult,
});

/**
 * Add a removed item back (#1190), fresh: a new tool from the kit's current
 * version of it, with none of its old minutes, fill or learning. A maker's item
 * that stood for a tool of their own stands for it again while they hold it.
 * `unavailable` when the kit's current version no longer has the item, or it was
 * taken down (#1248); `closed`
 * when kits are off, the copy isn't theirs, its kit is gone or delisted, or the
 * item isn't removed. On a kit Xolace hasn't checked it takes the same yes as `add`, and
 * the item comes from the version `versionForHolder` allows: what its maker
 * writes after they stop sharing stays theirs (#1240).
 */
export const restoreItem = mutation({
	args: {
		acknowledgedUnreviewed: v.optional(v.boolean()),
		installId: v.id("kit_installs"),
		itemKey: v.string(),
	},
	handler: async (ctx, { acknowledgedUnreviewed, installId, itemKey }) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return closed;
		}
		const install = await ctx.db.get("kit_installs", installId);
		if (!install || install.emotionalProfileId !== profile._id) {
			return closed;
		}
		const entry = install.items.find((i) => i.itemKey === itemKey);
		const wasRemoved = entry?.removed === true;
		const kit = await ctx.db.get("kits", install.kitId);
		if (
			!(
				wasRemoved &&
				kit &&
				KEPT_FOR_COPIES.has(kit.shelf) &&
				mayAddBack(kit, profile._id)
			)
		) {
			return closed;
		}
		const version = await restoredFrom(ctx, kit, install);
		if (
			version &&
			linkOnlyTo(kit, version, profile._id) &&
			!acknowledgedUnreviewed
		) {
			return needsAcknowledgement;
		}
		const item = version?.items.find((i) => i.itemKey === itemKey);
		if (!(version && item) || itemTakenDown(kit, itemKey)) {
			return unavailable;
		}
		const stoodFor = entry?.own ? entry.toolId : entry?.goneToolId;
		const theirs =
			stoodFor &&
			(await ownToolOnChain(
				ctx,
				await memoryAccess(ctx, profile._id, "rememberScreen"),
				stoodFor,
				Date.now()
			));
		if (theirs) {
			await patchEntry(ctx, install, {
				itemKey,
				own: true,
				toolId: theirs,
				version: version.number,
			});
			return done;
		}
		const toolId = await addKitTool(
			ctx,
			{ profileId: profile._id },
			{ installId, kitId: kit._id, version: version.number },
			item
		);
		await patchEntry(ctx, install, {
			itemKey,
			...(stoodFor ? { goneToolId: stoodFor } : {}),
			toolId,
			version: version.number,
		});
		return done;
	},
	returns: takesUncheckedResult,
});

/** Their copy and the newer version they may take, or null: nothing to update. */
async function updateFor(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	installId: Id<"kit_installs">
) {
	const theirs = kitsEnabled()
		? await theirCopy(ctx, profileId, installId)
		: null;
	const next = theirs && (await newerVersion(ctx, theirs.install, theirs.kit));
	return theirs && next ? { ...theirs, next } : null;
}

/**
 * What the update badge in Your kits opens (#1243): each item the newest
 * version its maker sent would change, before they choose. `edited` is one they
 * put in their own words: it stays theirs, with the maker's text here to take
 * instead (`applyUpdate`'s `makersFor`). `dropped` stays in their kit. Null
 * with nothing to update. Choosing "Not now" calls nothing. It takes the
 * install id as the route's text, so a link with a broken id reads as nothing
 * to update rather than failing.
 */
export const updateSummary = query({
	args: { installId: v.string() },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const installId = ctx.db.normalizeId("kit_installs", args.installId);
		const update = installId && (await updateFor(ctx, profile._id, installId));
		if (!update) {
			return null;
		}
		const { install, kit, next } = update;
		const changes = await changesTo(ctx, install, next);
		return {
			items: changes.map((change) => ({
				change: change.kind,
				item: clientItem(change.item),
				...(change.kind === "edited" && change.takes
					? { takes: change.takes }
					: {}),
			})),
			...(linkOnlyTo(kit, next, profile._id)
				? { linkOnly: true as const }
				: {}),
			name: next.name,
			version: next.number,
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			items: v.array(
				v.object({
					change: v.union(
						v.literal("changed"),
						v.literal("new"),
						v.literal("dropped"),
						v.literal("edited")
					),
					/** The maker's words: from the new version, or their last for a dropped one. */
					item: clientItemValidator,
					/**
					 * On an `edited` one, what changes though their words stay: it does
					 * the maker's `new` action, or its timer or person to reach is gone.
					 */
					takes: v.optional(
						v.union(
							v.literal("new"),
							v.literal("no_timer"),
							v.literal("no_reach_out")
						)
					),
				})
			),
			/** Not checked by Xolace: say so beside Update, which then says yes to it. */
			linkOnly: v.optional(v.literal(true)),
			/** The kit's name in the new version. */
			name: v.string(),
			version: v.number(),
		})
	),
});

/**
 * Update their copy to the version `updateSummary` showed (#1190), merged item
 * by item (`moveTo`). `makersFor` names the items they edited that take the
 * maker's words after all; one the summary doesn't show as `edited` keeps
 * theirs, whatever is sent. A kit Xolace hasn't checked takes the same yes as
 * `add`. `unavailable` when that version isn't the newest one any more, so
 * nobody takes words they weren't shown; `closed` with nothing to update.
 */
export const applyUpdate = mutation({
	args: {
		acknowledgedUnreviewed: v.optional(v.boolean()),
		installId: v.id("kit_installs"),
		makersFor: v.optional(v.array(v.string())),
		version: v.number(),
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const update = await updateFor(ctx, profile._id, args.installId);
		if (!update) {
			return closed;
		}
		if (
			linkOnlyTo(update.kit, update.next, profile._id) &&
			!args.acknowledgedUnreviewed
		) {
			return needsAcknowledgement;
		}
		if (update.next.number !== args.version) {
			return unavailable;
		}
		const changes = await changesTo(ctx, update.install, update.next);
		const edited = new Set(
			changes.flatMap((c) => (c.kind === "edited" ? [c.item.itemKey] : []))
		);
		await moveTo(ctx, update.install, update.next, {
			makersFor: new Set(args.makersFor?.filter((key) => edited.has(key))),
		});
		return done;
	},
	returns: takesUncheckedResult,
});

/**
 * "Use the maker's version" of one item they edited (#1190): the words of the
 * kit version their copy's item is from, as a new version of its tool, so what
 * it earned stays. `unavailable` when it isn't edited.
 */
export const takeMakersVersion = mutation({
	args: { installId: v.id("kit_installs"), itemKey: v.string() },
	handler: async (ctx, { installId, itemKey }) => {
		const { profile } = await requireAuth(ctx);
		const theirs = kitsEnabled()
			? await theirCopy(ctx, profile._id, installId)
			: null;
		const entry = theirs?.install.items.find((i) => i.itemKey === itemKey);
		if (!(theirs && entry) || entry.removed) {
			return closed;
		}
		const { install } = theirs;
		const item = await makersItem(ctx, install.kitId, entry);
		if (!item || entry.userEditedAt === undefined) {
			return unavailable;
		}
		await patchEntry(
			ctx,
			install,
			await takeMakersWords(ctx, install, entry, item, entry.version)
		);
		return done;
	},
	returns: itemChangeResult,
});
