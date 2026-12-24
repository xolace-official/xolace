import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { anchorVersion } from "../followUps/eventVersion";
import { safeguardActiveOn } from "../lib/offerSafeguard";
import { hasPremium } from "../lib/premium";
import { ventMinutes } from "../lib/ventMinutes";
import { kitToolOnChain, personalMemoryOn } from "../memory/gate";
import { isKitTool } from "../memory/kitTools";
import {
	escalatedRecently,
	openEscalationCard,
} from "../outreach/escalationHold";
import { contentAvailable } from "./content";
import { copyOfTool, shownTool, theirInstalledItem } from "./installItems";
import { makerBlocked } from "./makerBlocks";
import { clientNeeds } from "./read";
import { kitsEnabled } from "./switch";
import {
	type ExperimentMoment,
	type InstallItem,
	type KitItem,
	kitItemValidator,
	type StressExperiment,
} from "./validators";

/**
 * When Xolace may offer a kit item unasked (#1195): a stress experiment. Every
 * moment asks `kitItemOffer` here, and shows the offer through
 * `./experimentCard.ts`, which asks again before it writes anything. An item
 * they open themselves, or Talk names when asked, is never one.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
export const OFFERS_A_WEEK = 2;
/** "Felt worse after" this often, and it isn't offered until they use it themselves. */
const HEAVIER_STOPS_AT = 2;

const OPEN_STATUSES = ["pending", "ready", "shown"] as const;

/** An offer as the app draws it, and what opens it. */
export const kitItemOfferValidator = v.object({
	installId: v.id("kit_installs"),
	itemKey: v.string(),
	kind: v.union(...kitItemValidator.members.map((m) => m.fields.kind)),
	kitId: v.id("kits"),
	name: v.string(),
	/** The kit's need, as its label; absent when it has none in use. */
	need: v.optional(v.string()),
});
export type KitItemOffer = Infer<typeof kitItemOfferValidator>;

/** What an offer is made on: a check-in, with its session when it has one, or a session. */
export interface OfferSource {
	card?: Doc<"follow_up_cards">;
	session?: Doc<"sessions">;
}

/** The moment an offer is made at, and what it's made on. */
export interface OfferPlace {
	moment: ExperimentMoment;
	source: OfferSource;
}

export type ExperimentCard = Doc<"follow_up_cards"> & {
	stressExperiment: StressExperiment;
};

export const isOpenExperiment = (
	card: Doc<"follow_up_cards"> | null
): card is ExperimentCard =>
	card?.stressExperiment !== undefined &&
	card.stressExperiment.endedAt === undefined &&
	(OPEN_STATUSES as readonly string[]).includes(card.status);

/** The offer still waiting on its check-in, if any: at most one. */
export async function openExperiment(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<ExperimentCard | null> {
	for (const status of OPEN_STATUSES) {
		const cards = ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_status", (q) =>
				q.eq("emotionalProfileId", profileId).eq("status", status)
			);
		for await (const card of cards) {
			if (isOpenExperiment(card)) {
				return card;
			}
		}
	}
	return null;
}

const madeOn = (
	{ fromCardId, sessionId }: StressExperiment,
	{ card, session }: OfferSource
) =>
	(session !== undefined && sessionId === session._id) ||
	(card !== undefined && fromCardId === card._id);

/** The open offer made at this moment on this session or check-in: still on screen. */
export async function openOfferHere(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	moment: ExperimentMoment,
	source: OfferSource
): Promise<ExperimentCard | null> {
	const open = await openExperiment(ctx, profileId);
	return open?.stressExperiment.moment === moment &&
		madeOn(open.stressExperiment, source)
		? open
		: null;
}

/** One open, one per session (or check-in without one) and two a week, by offers shown. */
async function withinCaps(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	source: OfferSource,
	now: number
): Promise<boolean> {
	if (await openExperiment(ctx, profileId)) {
		return false;
	}
	const weekAgo = now - WEEK_MS;
	const from = Math.min(
		weekAgo,
		source.session?.createdAt ?? now,
		source.card?.createdAt ?? now
	);
	let thisWeek = 0;
	const cards = ctx.db
		.query("follow_up_cards")
		.withIndex("by_profile_created", (q) =>
			q.eq("emotionalProfileId", profileId).gte("createdAt", from)
		);
	for await (const { stressExperiment } of cards) {
		if (!stressExperiment) {
			continue;
		}
		if (madeOn(stressExperiment, source)) {
			return false;
		}
		if (stressExperiment.offeredAt > weekAgo) {
			thisWeek += 1;
		}
	}
	return thisWeek < OFFERS_A_WEEK;
}

/**
 * The moment a check-in's next step is: an event check-in's own card is that
 * check-in's (#1252), any session's card its follow-up's. Read off the card,
 * never told by the app.
 */
export function momentOf({
	checkInKind,
	origin,
}: Pick<Doc<"follow_up_cards">, "checkInKind" | "origin">): Exclude<
	ExperimentMoment,
	"solo_path"
> {
	if (origin !== "event_check_in") {
		return "next_step";
	}
	return checkInKind === "moment" ? "moment_check_in" : "event_check_in";
}

/**
 * The day after an event, whichever card asks and whatever was answered: no
 * offer then (#1220). A moment has no day after; its card asks one question
 * before and after midnight.
 */
const theDayAfter = async (
	ctx: QueryCtx,
	card: Doc<"follow_up_cards">,
	now: number
): Promise<boolean> =>
	card.checkInKind === "day_after" ||
	(await anchorVersion(ctx, card, now)) === "after";

const AT_GENTLE_OR_ABOVE = new Set<string | undefined>([
	"gentle",
	"elevated",
	"crisis",
]);

/** Nothing about them or this session says it's a hard time: no offer then. */
async function calmEnough(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	{ card, session }: OfferSource,
	now: number
): Promise<boolean> {
	if (
		card?.escalationDerived ||
		card?.tier === "acute" ||
		AT_GENTLE_OR_ABOVE.has(session?.safeguardLevel) ||
		// "Not quite" lowered it since: it was still said on a hard day.
		session?.flagLoweredAt !== undefined ||
		session?.escalationTriggered
	) {
		return false;
	}
	const latest = await ctx.db
		.query("sessions")
		.withIndex("by_profile_time", (q) => q.eq("emotionalProfileId", profileId))
		.order("desc")
		.first();
	return !(
		safeguardActiveOn(latest ?? undefined) ||
		(await escalatedRecently(ctx, profileId, now)) ||
		(await openEscalationCard(ctx, profileId, now))
	);
}

/** They let Xolace offer from their kits; a missing setting is on. */
async function suggestionsOn(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const prefs = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.unique();
	return prefs?.suggestFromKits !== false;
}

/**
 * Whether they and this moment allow an offer at all: asked before one is made,
 * and again while it's still on screen.
 */
async function offersAllowed(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	source: OfferSource,
	now: number
): Promise<boolean> {
	return (
		kitsEnabled() &&
		// The check-in after an offer never makes another.
		source.card?.stressExperiment === undefined &&
		!(source.card && (await theDayAfter(ctx, source.card, now))) &&
		(await personalMemoryOn(ctx, profileId)) &&
		(await suggestionsOn(ctx, profileId)) &&
		(await calmEnough(ctx, profileId, source, now))
	);
}

/** Whether any item may be offered now, before which one. */
export async function mayOffer(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	source: OfferSource,
	now: number
): Promise<boolean> {
	return (
		(await offersAllowed(ctx, profileId, source, now)) &&
		(await withinCaps(ctx, profileId, source, now))
	);
}

const backedOff = (entry: InstallItem, now: number) =>
	(entry.heavierCount ?? 0) >= HEAVIER_STOPS_AT ||
	(entry.quietUntil ?? 0) > now;

/** Whether they can use all of it at this moment, on their plan, today. */
async function usableNow(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	kind: KitItem["kind"],
	moment: ExperimentMoment,
	now: number
): Promise<boolean> {
	if (kind === "reflection") {
		return moment !== "solo_path";
	}
	if (kind !== "track" && kind !== "vent") {
		return true;
	}
	const profile = await ctx.db.get("emotional_profiles", profileId);
	if (!profile) {
		return false;
	}
	const plus = await hasPremium(ctx, profile);
	return kind === "track" ? plus : ventMinutes(profile, plus, now).left > 0;
}

/** The offer of one kit tool, or null when this one mustn't be offered now. */
export async function offerOf(
	ctx: QueryCtx,
	tool: Doc<"memory_items">,
	moment: ExperimentMoment,
	now: number
): Promise<KitItemOffer | null> {
	if (!isKitTool(tool)) {
		return null;
	}
	const profileId = tool.emotionalProfileId;
	const shown = await shownTool(ctx, tool);
	const copy = shown && !shown.keptFromAi && (await copyOfTool(ctx, tool));
	if (!copy || copy.install.offersOff || backedOff(copy.entry, now)) {
		return null;
	}
	const kit = await ctx.db.get("kits", copy.install.kitId);
	if (!kit || (await makerBlocked(ctx, profileId, kit))) {
		return null;
	}
	const found = await theirInstalledItem(
		ctx,
		profileId,
		copy.install._id,
		copy.entry.itemKey
	);
	if (
		!(
			found &&
			(await contentAvailable(ctx, found.makers)) &&
			(await usableNow(ctx, profileId, found.makers.kind, moment, now))
		)
	) {
		return null;
	}
	return await drawn(ctx, found);
}

/** Whether any of their tools could be offered then: asked before a search, which costs. */
export async function anyOfferable(
	ctx: QueryCtx,
	tools: Doc<"memory_items">[],
	moment: ExperimentMoment,
	now: number
): Promise<boolean> {
	for (const tool of tools) {
		if (await offerOf(ctx, tool, moment, now)) {
			return true;
		}
	}
	return false;
}

async function drawn(
	ctx: QueryCtx,
	{ install, item }: { install: Doc<"kit_installs">; item: KitItem }
): Promise<KitItemOffer> {
	const kit = await ctx.db.get("kits", install.kitId);
	const [need] = kit ? await clientNeeds(ctx, kit.needs) : [];
	return {
		installId: install._id,
		itemKey: item.itemKey,
		kind: item.kind,
		kitId: install.kitId,
		name: item.name,
		...(need ? { need: need.label } : {}),
	};
}

/**
 * The kit item to offer unasked at this moment, or null. `ranked` is their
 * tools that fit, best first (fit × weight, own and kit tools together): one of
 * their own ahead of every offerable kit tool wins, and nothing is offered. An
 * offer already shown here stays until it ends, while it still may be offered.
 */
export async function kitItemOffer(
	ctx: QueryCtx,
	args: OfferPlace & {
		now: number;
		profileId: Id<"emotional_profiles">;
		ranked: Doc<"memory_items">[];
	}
): Promise<KitItemOffer | null> {
	const { moment, now, profileId, ranked, source } = args;
	if (!kitsEnabled()) {
		return null;
	}
	const here = await openOfferHere(ctx, profileId, moment, source);
	if (here) {
		return await offerShown(ctx, here, source, now);
	}
	if (!(await mayOffer(ctx, profileId, source, now))) {
		return null;
	}
	for (const tool of ranked) {
		if (!isKitTool(tool)) {
			return null;
		}
		const offer = await offerOf(ctx, tool, moment, now);
		if (offer) {
			return offer;
		}
	}
	return null;
}

/** An offer already shown, as it's drawn again; null once it mustn't be offered. */
export async function offerShown(
	ctx: QueryCtx,
	{ emotionalProfileId, stressExperiment }: ExperimentCard,
	source: OfferSource,
	now: number
): Promise<KitItemOffer | null> {
	if (!(await offersAllowed(ctx, emotionalProfileId, source, now))) {
		return null;
	}
	const { installId, itemKey, moment } = stressExperiment;
	const install = installId && (await ctx.db.get("kit_installs", installId));
	const entry = install
		? install.items.find((i) => i.itemKey === itemKey)
		: undefined;
	const tool =
		entry && (await kitToolOnChain(ctx, emotionalProfileId, entry.toolId));
	return tool ? await offerOf(ctx, tool, moment, now) : null;
}
