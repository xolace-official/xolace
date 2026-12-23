import type { FunctionArgs } from "convex/server";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { asAdmin, asNewUser, type SeededUser } from "../test/harness.helpers";
import type { MadeItem } from "./validators";

/** A maker with a kit to put on the shelf, for the tests of a review's two sides (#1244). */

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

export const NOW = Date.UTC(2026, 11, 20, 15);

export const plain = (name: string, more: Partial<MadeItem> = {}): MadeItem =>
	({
		draftedBy: "maker",
		howToTell: "",
		kind: "plain",
		name,
		steps: [],
		whenToUse: "When it all gets loud",
		...more,
	}) as MadeItem;

export const declareAge = (u: SeededUser, dateOfBirth = "1990-05-01") =>
	u.t.mutation(api.age.declarations.declare, {
		dateOfBirth,
		platform: "ios",
		promptVersion: "kit_submission.v1",
		surface: "kit_submission",
	});

/** An adult maker, and someone else. */
export async function setUp() {
	const maker = await asNewUser();
	maker.root.registerComponent(
		"rateLimiter",
		rateLimiterSchema,
		rateLimiterModules
	);
	const other = await asNewUser(2, maker.root);
	await maker.root.run((ctx) =>
		ctx.db.insert("kit_needs", {
			active: true,
			label: "Exams",
			order: 0,
			slug: "exams",
			updatedAt: NOW,
			updatedBy: "test",
		})
	);
	await declareAge(maker);
	return { maker, other };
}

/** A piece of theirs, ready to put in a kit. */
export const ownPiece = (u: SeededUser) =>
	u.root.run((ctx) =>
		ctx.db.insert("pieces", {
			audioKey: "pieces/one.mp3",
			description: "slow piano",
			emotionalProfileId: u.profileId,
			instrumental: true,
			lengthS: 60,
			modelId: "music_v1",
			origin: "kit",
			price: 100,
			requestedAt: NOW,
			requestId: "r1",
			state: "ready",
		})
	);

export const KIT = {
	coverKey: "ember",
	forWhen: "The night before an exam",
	items: [plain("Walk"), plain("Call a friend"), plain("Make tea")],
	name: "Exam night",
};

export async function made(
	u: SeededUser,
	more: Partial<typeof KIT> = {}
): Promise<Id<"kits">> {
	const result = await u.t.mutation(api.kits.make.save, {
		...KIT,
		...more,
		from: "scratch",
		needs: ["exams"],
		prompted: false,
		todayStartsAt: NOW,
	});
	if (!result.ok) {
		throw new Error(`not saved: ${result.code}`);
	}
	return result.kitId;
}

/** Their own kit made from one they have, as "Make your own" saves it. */
export async function remixed(u: SeededUser, remixOfKitId: Id<"kits">) {
	const result = await u.t.mutation(api.kits.make.save, {
		...KIT,
		from: "remix",
		needs: ["exams"],
		prompted: false,
		remixOfKitId,
		todayStartsAt: NOW,
	});
	if (!result.ok) {
		throw new Error(`not saved: ${result.code}`);
	}
	return result.kitId;
}

/** Removes their copy; a kit of theirs nobody else had goes with it. */
export async function removeCopy(u: SeededUser, kitId: Id<"kits">) {
	const install = await u.root.run((ctx) =>
		ctx.db
			.query("kit_installs")
			.withIndex("by_emotionalProfileId_and_kitId", (q) =>
				q.eq("emotionalProfileId", u.profileId).eq("kitId", kitId)
			)
			.unique()
	);
	if (!install) {
		throw new Error("no copy");
	}
	await u.t.mutation(api.kits.install.uninstall, { installId: install._id });
}

export const starting = (u: SeededUser, kitId: string) =>
	u.t.query(api.kits.review.start, { kitId, now: NOW });

type SubmitArgs = FunctionArgs<typeof api.kits.review.submit>;

/** Sends the version the consent screen shows now, with every consent. */
export async function submit(
	u: SeededUser,
	kitId: string,
	more: Partial<SubmitArgs> = {}
) {
	const shown = await starting(u, kitId);
	return await u.t.action(api.kits.review.submit, {
		consents: { everyone: true, health: true, licence: true },
		consentVersion: "shelf.v1",
		credit: { campus: "KNUST", firstName: "Efua" },
		kitId,
		versionId: shown?.versionId ?? "",
		...more,
	});
}

/** Their kit, waiting for review. */
export async function submitted(u: SeededUser, more: Partial<typeof KIT> = {}) {
	const kitId = await made(u, more);
	const result = await submit(u, kitId);
	if (!result.ok) {
		throw new Error(`not submitted: ${result.code}`);
	}
	const reviewId = await u.root.run(
		async (ctx) => (await ctx.db.get("kits", kitId))?.pendingReviewId
	);
	if (!reviewId) {
		throw new Error("no review");
	}
	return { kitId, reviewId };
}

/** One of the made-up admins who may decide. */
export const admin = (u: SeededUser, n = 9) => asAdmin(n, u.root);

export const decide = (
	u: SeededUser,
	reviewId: Id<"kit_reviews">,
	more: Partial<FunctionArgs<typeof api.admin.kits.decide>> = {},
	n = 9
) =>
	admin(u, n).mutation(api.admin.kits.decide, {
		outcome: "approved",
		reviewId,
		rulesVersion: "1",
		...more,
	});

export const pageOf = (
	u: SeededUser,
	at: { kitId?: string; shareId?: string }
) => u.t.query(api.kits.page.get, { ...at, now: NOW });

/** Renames the kit's first item, as its maker would. */
export async function edit(u: SeededUser, kitId: string, name: string) {
	const kit = await u.t.query(api.kits.make.editing, { kitId, now: NOW });
	if (!kit) {
		return "not editable" as const;
	}
	const { delisted: _delisted, onShelf: _onShelf, ...words } = kit;
	const items = kit.items
		.filter((item) => item.itemKey)
		.map(({ key: _, picked: __, ...item }, at) =>
			at === 0 ? { ...item, name } : item
		) as MadeItem[];
	return await u.t.mutation(api.kits.make.saveVersion, {
		...words,
		items,
		kitId,
	});
}

/** A kit of `maker`'s that's on the shelf. */
export async function listed(
	maker: SeededUser,
	more: Partial<typeof KIT> = {}
) {
	const { kitId, reviewId } = await submitted(maker, more);
	await decide(maker, reviewId);
	return kitId;
}

export async function add(u: SeededUser, kitId: Id<"kits">) {
	const added = await u.t.mutation(api.kits.install.add, {
		kitId,
		source: "shelf",
	});
	if (!added.ok) {
		throw new Error(added.code);
	}
	return added.installId;
}

/** The maker sends the version they saved last by link, and `u` adds it from there. */
export async function addByLink(
	maker: SeededUser,
	u: SeededUser,
	kitId: Id<"kits">
) {
	const shareId = "a".repeat(24);
	await maker.root.run(async (ctx) => {
		await ctx.db.insert("kit_links", {
			createdAt: NOW,
			kitId,
			sentVersionId: (await ctx.db.get("kits", kitId))?.liveVersionId,
			shareId,
		});
		await ctx.db.patch("kits", kitId, { linkedAt: NOW });
	});
	const added = await u.t.mutation(api.kits.install.add, {
		acknowledgedUnreviewed: true,
		shareId,
		source: "link_in_app",
	});
	if (!added.ok) {
		throw new Error(added.code);
	}
	return added.installId;
}
