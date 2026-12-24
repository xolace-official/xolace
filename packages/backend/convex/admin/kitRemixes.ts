import { type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { madeState } from "../kits/mine";
import { neverShared } from "../kits/neverShared";
import { liveCarriesTakenDown } from "../kits/takenWords";
import { creditValidator, makerTypeValidator } from "../kits/validators";
import { adminQuery } from "../lib/adminAuth";
import { staffLiveVersion } from "./kits";

/**
 * The kits made from a kit, for its page (#1248): what to look at by hand once
 * it, or an item of it, is taken down. The takedown takes what it finds of it
 * from each (`reach`, `../kits/takedown.ts`); `carries` marks one that others
 * could still get it from. As on the Kits list, one its maker never shared
 * isn't here.
 */

/** Every remix is passed over, as `reach` does: `ancestorKitIds` has no index. */
const REMIXES_READ = 4000;
const REMIXES_SHOWN = 100;

const remixRowValidator = v.object({
	/** What others get of it still has something that was taken down of a kit it came from. */
	carries: v.optional(v.literal(true)),
	credit: v.optional(creditValidator),
	/** Made from this kit itself, not from a remix of it. */
	direct: v.boolean(),
	id: v.id("kits"),
	makerType: makerTypeValidator,
	name: v.string(),
	/** Where it stands, as "Kits you made" works it out (`../kits/mine.ts`). */
	state: v.string(),
});

/**
 * Newest first. `complete` is false past either cap: then some aren't shown, and
 * past the read cap those that show may not be the newest.
 */
export const list = adminQuery({
	args: { kitId: v.string() },
	handler: async (ctx, args) => {
		const kitId = ctx.db.normalizeId("kits", args.kitId);
		const remixes: Infer<typeof remixRowValidator>[] = [];
		if (!kitId) {
			return { complete: true, remixes };
		}
		const found: Doc<"kits">[] = [];
		let complete = true;
		let read = 0;
		// Newest id first, so the kits made from nothing come last: it stops there.
		for await (const remix of ctx.db
			.query("kits")
			.withIndex("by_remixOfKitId_and_shelf")
			.order("desc")) {
			if (remix.remixOfKitId === undefined) {
				break;
			}
			read += 1;
			if (read > REMIXES_READ) {
				complete = false;
				break;
			}
			if (
				(remix.remixOfKitId === kitId ||
					remix.ancestorKitIds?.includes(kitId)) &&
				!neverShared(remix)
			) {
				found.push(remix);
			}
		}
		// The index runs by the kit each was made from, then its shelf: not by age.
		found.sort((a, b) => b._creationTime - a._creationTime);
		for (const remix of found) {
			const version = await staffLiveVersion(ctx, remix);
			if (!version) {
				continue;
			}
			if (remixes.length === REMIXES_SHOWN) {
				complete = false;
				break;
			}
			remixes.push({
				...((await liveCarriesTakenDown(ctx, remix))
					? { carries: true as const }
					: {}),
				credit: remix.credit,
				direct: remix.remixOfKitId === kitId,
				id: remix._id,
				makerType: remix.makerType,
				name: version.name,
				state: await madeState(ctx, remix),
			});
		}
		return { complete, remixes };
	},
	returns: v.object({
		complete: v.boolean(),
		remixes: v.array(remixRowValidator),
	}),
});
