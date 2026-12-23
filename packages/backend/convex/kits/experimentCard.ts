import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	mutation,
	type QueryCtx,
} from "../_generated/server";
import type { AnchorAnswer } from "../followUps/anchors";
import {
	cancelFollowUpWorkflow,
	startFollowUpCadence,
} from "../followUps/cadence";
import { requireAuth } from "../lib/auth";
import { followUpCadence, isCardWaiting } from "../lib/followUpCadence";
import { planOf } from "../memory/analytics";
import { kitToolById, kitToolOnChain, memoryAccess } from "../memory/gate";
import { kitSourceOf as toolSourceOf } from "../memory/kitTools";
import { collapseCard } from "../outreach/telegram/checkIn";
import { captureKit, kitSourceOf } from "./analytics";
import { copyOfTool } from "./installItems";
import {
	isOpenExperiment,
	mayOffer,
	momentOf,
	type OfferSource,
	offerOf,
	offerShown,
	openExperiment,
	openOfferHere,
} from "./stressExperiment";
import { TRIED_SOMETHING } from "./triedWords";
import type { ExperimentMoment, InstallItem } from "./validators";

/**
 * A stress experiment's check-in (#1251), from its offer being shown to its one
 * end. It's an ordinary follow-up card anchored on the kit tool, with no session
 * of its own, on the ordinary nudges. It keeps no name: what it asks is worded
 * from the tool as it's read (`followUps/rewrite.ts`), so nothing of a kit item
 * outlives the item, memory off or a takedown.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** Ignored or dismissed this often, an item isn't offered for `QUIET_MS`. */
const IGNORED_QUIETS_AT = 2;
const QUIET_MS = 30 * DAY_MS;

/**
 * Where an offer was drawn: a check-in's next step, or a session's solo path.
 * An event or moment check-in's is a next step too; which moment it counts as
 * is read off its card (`momentOf`).
 */
const offeredFromValidator = v.union(
	v.object({
		cardId: v.id("follow_up_cards"),
		moment: v.literal("next_step"),
	}),
	v.object({
		moment: v.literal("solo_path"),
		sessionId: v.id("sessions"),
	})
);

/** The moment, and what it was offered on, checked theirs; null when it isn't. */
async function whereOffered(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	from: Infer<typeof offeredFromValidator>
): Promise<{ moment: ExperimentMoment; source: OfferSource } | null> {
	if (from.moment === "solo_path") {
		const session = await ctx.db.get("sessions", from.sessionId);
		return session?.emotionalProfileId === profileId
			? { moment: from.moment, source: { session } }
			: null;
	}
	const card = await ctx.db.get("follow_up_cards", from.cardId);
	if (card?.emotionalProfileId !== profileId) {
		return null;
	}
	const session = card.sessionId
		? await ctx.db.get("sessions", card.sessionId)
		: undefined;
	return session === null
		? null
		: { moment: momentOf(card), source: { card, session } };
}

/**
 * The offer's row is on screen: it counts from here, and its check-in is made.
 * The rules are asked again, so nothing is written for an item that stopped
 * being offerable. Showing it again writes nothing. False when it's refused:
 * the app takes the offer down.
 */
export const shown = mutation({
	args: {
		from: offeredFromValidator,
		installId: v.id("kit_installs"),
		itemKey: v.string(),
	},
	handler: async (ctx, { from, installId, itemKey }) => {
		const { profile } = await requireAuth(ctx);
		const at = await whereOffered(ctx, profile._id, from);
		if (!at) {
			return false;
		}
		const checkIn = await startExperiment(ctx, {
			installId,
			itemKey,
			profileId: profile._id,
			...at,
		});
		return checkIn !== null;
	},
	returns: v.boolean(),
});

/** The write behind every moment's "shown"; the check-in's id, or null when refused. */
export async function startExperiment(
	ctx: MutationCtx,
	args: {
		installId: Id<"kit_installs">;
		itemKey: string;
		moment: ExperimentMoment;
		profileId: Id<"emotional_profiles">;
		source: OfferSource;
	}
): Promise<Id<"follow_up_cards"> | null> {
	const { installId, itemKey, moment, profileId, source } = args;
	const now = Date.now();
	const here = await openOfferHere(ctx, profileId, moment, source);
	if (here) {
		return (await offerShown(ctx, here, source, now)) ? here._id : null;
	}
	if (!(await mayOffer(ctx, profileId, source, now))) {
		return null;
	}
	const install = await ctx.db.get("kit_installs", installId);
	const entry = install?.items.find((i) => i.itemKey === itemKey);
	const tool = entry && (await kitToolOnChain(ctx, profileId, entry.toolId));
	const offer = tool && (await offerOf(ctx, tool, moment, now));
	const kit = install && (await ctx.db.get("kits", install.kitId));
	if (!(tool && offer && kit) || offer.installId !== installId) {
		return null;
	}
	const cadence = followUpCadence({});
	const cardId = await ctx.db.insert("follow_up_cards", {
		anchorItemId: tool._id,
		anchorKind: "tool",
		anchorQuestion: TRIED_SOMETHING,
		cardText: TRIED_SOMETHING,
		createdAt: now,
		emotionalProfileId: profileId,
		escalationDerived: false,
		status: "pending",
		stressExperiment: {
			installId,
			itemKey,
			moment,
			offeredAt: now,
			...(source.session ? { sessionId: source.session._id } : {}),
			...(source.card ? { fromCardId: source.card._id } : {}),
		},
		tier: cadence.tier,
		workflowId: await startFollowUpCadence(ctx, profileId, cadence),
	});
	await captureKit(ctx, "stress_experiment_offered", profileId, {
		item_kind: offer.kind,
		kit_source: kitSourceOf(kit),
		maker_type: kit.makerType,
		moment,
		plan: await planOf(ctx, profileId),
	});
	return cardId;
}

/**
 * "Not now", or picking something else, where the open offer is drawn. One that
 * can't be offered any more was taken down, not passed on: it teaches nothing.
 */
export const dismiss = mutation({
	args: { from: offeredFromValidator },
	handler: async (ctx, { from }) => {
		const { profile } = await requireAuth(ctx);
		const at = await whereOffered(ctx, profile._id, from);
		const open =
			at && (await openOfferHere(ctx, profile._id, at.moment, at.source));
		// Already back to be asked about: that's the check-in's to answer.
		if (at && open?.status === "pending") {
			const stands = await offerShown(ctx, open, at.source, Date.now());
			await closeExperiment(ctx, open, "dismissed", {
				learns: stands !== null,
			});
		}
		return null;
	},
	returns: v.null(),
});

type Ending =
	| { answer?: AnchorAnswer; how: "answered" }
	| { how: "dismissed" | "lapsed" };

/** Whether they finished the item since it was offered. */
async function triedSince(
	ctx: QueryCtx,
	card: Doc<"follow_up_cards">,
	offeredAt: number
): Promise<boolean> {
	const access = await memoryAccess(ctx, card.emotionalProfileId, "followUp");
	const tool =
		access.personalMemory && card.anchorItemId
			? await kitToolById(ctx, card.emotionalProfileId, card.anchorItemId)
			: null;
	return (tool?.usedAt ?? 0) >= offeredAt;
}

/** What an ending does to how soon the item is offered again. */
function backOff(
	{ heavierCount = 0, ignoredCount = 0, ...entry }: InstallItem,
	ending: Ending,
	{ now, tried }: { now: number; tried: boolean }
): InstallItem {
	if (ending.how === "answered" && ending.answer !== "didnt_get_to_it") {
		const heavier = heavierCount + (ending.answer === "heavier" ? 1 : 0);
		return { ...entry, ...(heavier ? { heavierCount: heavier } : {}) };
	}
	const kept = {
		...entry,
		...(heavierCount ? { heavierCount } : {}),
	};
	if (tried || ending.how === "answered") {
		return { ...kept, ...(ignoredCount ? { ignoredCount } : {}) };
	}
	return ignoredCount + 1 >= IGNORED_QUIETS_AT
		? { ...kept, quietUntil: now + QUIET_MS }
		: { ...kept, ignoredCount: ignoredCount + 1 };
}

/**
 * The one end of an offer, whoever ends it: marks it, sends
 * `stress_experiment_ended` and keeps the item's back-offs. The card's own
 * status is the caller's. Nothing on an ordinary card, or one already ended.
 */
export async function endExperiment(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">,
	ending: Ending,
	{ learns = true }: { learns?: boolean } = {}
): Promise<void> {
	const { stressExperiment } = card;
	if (!stressExperiment || stressExperiment.endedAt !== undefined) {
		return;
	}
	const now = Date.now();
	const tried = await triedSince(ctx, card, stressExperiment.offeredAt);
	await ctx.db.patch("follow_up_cards", card._id, {
		stressExperiment: { ...stressExperiment, endedAt: now },
	});
	await captureKit(ctx, "stress_experiment_ended", card.emotionalProfileId, {
		...(ending.how === "answered" && ending.answer
			? { answer: ending.answer }
			: {}),
		how: ending.how,
		tried,
	});
	const { installId, itemKey } = stressExperiment;
	const install =
		learns && installId ? await ctx.db.get("kit_installs", installId) : null;
	if (install) {
		await ctx.db.patch("kit_installs", install._id, {
			items: install.items.map((entry) =>
				entry.itemKey === itemKey && !entry.removed
					? backOff(entry, ending, { now, tried })
					: entry
			),
		});
	}
}

/**
 * Closes an open offer's check-in unanswered. `learns: false` when it wasn't
 * their choice (memory off, the item gone): the item isn't held back for it.
 */
export async function closeExperiment(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">,
	how: "dismissed" | "lapsed",
	options?: { learns?: boolean }
): Promise<void> {
	if (!isOpenExperiment(card)) {
		return;
	}
	await ctx.db.patch("follow_up_cards", card._id, { status: "expired" });
	await cancelFollowUpWorkflow(ctx, card.workflowId);
	await collapseCard(ctx, card._id);
	await endExperiment(ctx, card, { how }, options);
}

/**
 * Memory off, or its item gone: an open check-in ends without holding the item
 * back, and the card no longer says which item it was about.
 */
export async function forgetExperiment(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">
): Promise<void> {
	await closeExperiment(ctx, card, "lapsed", { learns: false });
	const kept = (await ctx.db.get("follow_up_cards", card._id))
		?.stressExperiment;
	if (kept?.installId) {
		const { installId: _, itemKey: __, ...rest } = kept;
		await ctx.db.patch("follow_up_cards", card._id, { stressExperiment: rest });
	}
}

/**
 * They used the item. On an offer's own item that's the offer being tried;
 * otherwise they chose it themselves, and it may be offered again after "Felt
 * worse after". True when an offer was behind it.
 */
export async function usedKitTool(
	ctx: MutationCtx,
	tool: Doc<"memory_items">
): Promise<boolean> {
	const copy = await copyOfTool(ctx, tool);
	if (!copy) {
		return false;
	}
	const { entry, install } = copy;
	const open = (await openExperiment(ctx, tool.emotionalProfileId))
		?.stressExperiment;
	if (open?.installId === install._id && open.itemKey === entry.itemKey) {
		return true;
	}
	if (entry.heavierCount) {
		await ctx.db.patch("kit_installs", install._id, {
			items: install.items.map(({ heavierCount, ...i }) =>
				i.itemKey === entry.itemKey || heavierCount === undefined
					? i
					: { ...i, heavierCount }
			),
		});
	}
	return false;
}

/** Longer than any offer stays open: 14 days to be asked about, then 3 waiting. */
const OFFER_READ_MS = 30 * DAY_MS;

/**
 * Whether their last use of a kit tool was while an offer of it stood: that
 * offer's own check-in credits it, never a guess from another card's answer.
 */
export async function triedFromOffer(
	ctx: QueryCtx,
	tool: Doc<"memory_items">
): Promise<boolean> {
	const copy = toolSourceOf(tool);
	const { usedAt } = tool;
	if (!copy || usedAt === undefined) {
		return false;
	}
	const cards = ctx.db
		.query("follow_up_cards")
		.withIndex("by_profile_created", (q) =>
			q
				.eq("emotionalProfileId", tool.emotionalProfileId)
				.gte("createdAt", usedAt - OFFER_READ_MS)
				.lte("createdAt", usedAt)
		);
	for await (const { stressExperiment: offer } of cards) {
		if (
			offer?.installId === copy.installId &&
			offer.itemKey === copy.itemKey &&
			(offer.endedAt ?? usedAt) >= usedAt
		) {
			return true;
		}
	}
	return false;
}

/** What answers taught about offering their kit items, gone with memory off. */
export async function forgetBackOffs(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<void> {
	const installs = ctx.db
		.query("kit_installs")
		.withIndex("by_emotionalProfileId_and_createdAt", (q) =>
			q.eq("emotionalProfileId", profileId)
		);
	for await (const install of installs) {
		if (
			install.items.some(
				(i) => i.heavierCount || i.ignoredCount || i.quietUntil
			)
		) {
			await ctx.db.patch("kit_installs", install._id, {
				items: install.items.map(
					({ heavierCount: _h, ignoredCount: _i, quietUntil: _q, ...entry }) =>
						entry
				),
			});
		}
	}
}

/**
 * Back but never opened: once it no longer waits, the offer is over, so the
 * next one isn't held up by it.
 */
export const lapse = internalMutation({
	args: { cardId: v.id("follow_up_cards") },
	handler: async (ctx, { cardId }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		if (card?.status === "ready" && !isCardWaiting(card, Date.now())) {
			await closeExperiment(ctx, card, "lapsed");
		}
		return null;
	},
	returns: v.null(),
});
