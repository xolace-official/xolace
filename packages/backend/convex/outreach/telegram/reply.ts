import { type Infer, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import {
	type ActionCtx,
	internalAction,
	internalMutation,
	internalQuery,
	type QueryCtx,
} from "../../_generated/server";
import { checkWordsSafety } from "../../ai/intake/read";
import type { TalkPeak } from "../../ai/safeguard";
import { writeReply } from "../../ai/telegram/reply";
import type {
	ReplyCard,
	ReplyTrigger,
	ReplyTurn,
	TapAnswer,
} from "../../ai/telegram/replyPrompt";
import { raiseEscalation } from "../../escalation/events";
import { memoryNextStep } from "../../followUps/nextStep";
import {
	REFLECTION_MAX_LENGTH,
	resolveCardCore,
} from "../../followUps/resolve";
import { heldCardText } from "../../followUps/rewrite";
import {
	type CrisisContacts,
	crisisContactsFor,
	IASP_DIRECTORY_URL,
	type Resource,
} from "../../lib/crisisResources";
import { hasPremium } from "../../lib/premium";
import {
	domainValidator,
	reachValidator,
	triggerTypeValidator,
} from "../../lib/validators";
import { localDayKey } from "../../streaks/activityLog";
import { profileTimezone } from "../../streaks/state";
import { talkPreload } from "../../talk/remember";
import { captureOutreach, planOf } from "../analytics";
import {
	ESCALATION_HOLD_MS,
	escalatedRecently,
	openEscalationCard,
	telegramCrisisSince,
} from "../escalationHold";
import {
	type BurstLevel,
	burstLevelValidator,
	inboundKindValidator,
	pendingBurstValidator,
} from "../validators";
import { appLink, nextStepLink } from "./appLinks";
import {
	botApi,
	FORBIDDEN,
	SECOND_MS,
	TelegramApiError,
	TOO_MANY_REQUESTS,
} from "./botApi";
import {
	BURST_RECHECK_MS,
	BURST_WAIT_MS,
	DAILY_REPLY_CAP,
	SCREEN_HOLD_MS,
} from "./caps";
import {
	cardOf,
	isCardOpen,
	isCarefulCheckIn,
	type Keyboard,
	openCheckInsOf,
} from "./checkIn";
import {
	ANSWER_BUTTONS,
	CAP_REPLY,
	CAP_UPSELL,
	crisisReply,
	FIND_A_HELPLINE_BUTTON,
	GET_PLUS_BUTTON,
	MORE_SUPPORT_BUTTON,
	NEXT_STEP_BUTTON,
	OPEN_XOLACE_BUTTON,
	REPLY_FAILED,
	SUPPORT_RESOURCES_BUTTON,
} from "./copy";
import { identitiesOf, isLive } from "./lifecycle";

export const REFLECTION_WINDOW_MS = 30 * 60 * 1000;
const TURNS_KEPT = 6;
const TURNS_TTL_MS = 24 * 60 * 60 * 1000;
const TURN_MAX_CHARS = 500;
export const TEXT_MAX_CHARS = REFLECTION_MAX_LENGTH;
export const BURST_MAX_TEXTS = 10;

const tapAnswerValidator = v.union(
	v.literal("lighter"),
	v.literal("still_here"),
	v.literal("heavier")
);

export const replyJobValidator = v.object({
	chatId: v.string(),
	claimedAt: v.optional(v.number()),
	identityId: v.id("channel_identities"),
	linkedAt: v.number(),
	trigger: v.union(
		v.object({
			answer: tapAnswerValidator,
			cardId: v.id("follow_up_cards"),
			kind: v.literal("tap"),
		}),
		v.object({
			inboundEventId: v.optional(v.id("inbound_events")),
			kind: v.literal("text"),
			receivedAt: v.optional(v.number()),
			reflectionCardId: v.optional(v.id("follow_up_cards")),
			text: v.string(),
		})
	),
});
export type ReplyJob = Infer<typeof replyJobValidator>;

const turnValidator = v.object({
	role: v.union(v.literal("person"), v.literal("xolace")),
	text: v.string(),
});

const contextValidator = v.object({
	card: v.union(
		v.null(),
		v.object({
			answer: v.optional(tapAnswerValidator),
			domain: v.optional(domainValidator),
			text: v.string(),
		})
	),
	memory: v.string(),
	nextStep: v.optional(v.id("follow_up_cards")),
	reach: reachValidator,
	recentCrisis: v.boolean(),
	turns: v.array(turnValidator),
});

async function cardInView(
	ctx: QueryCtx,
	identity: Doc<"channel_identities">
): Promise<Doc<"follow_up_cards"> | null> {
	for (const delivery of await openCheckInsOf(ctx, identity.externalId)) {
		const card = await cardOf(ctx, delivery);
		if (
			isCardOpen(card) &&
			card?.emotionalProfileId === identity.emotionalProfileId
		) {
			return card;
		}
	}
	const cards = ctx.db
		.query("follow_up_cards")
		.withIndex("by_profile_created", (q) =>
			q.eq("emotionalProfileId", identity.emotionalProfileId)
		)
		.order("desc");
	for await (const card of cards) {
		if (!neverAnswered(card)) {
			return card;
		}
	}
	return null;
}

/**
 * A kit offer's check-in (#1251) that hasn't come back yet, or closed with no
 * answer: turning the offer down closes it before anything was asked.
 */
const neverAnswered = (card: Doc<"follow_up_cards">): boolean =>
	card.stressExperiment !== undefined &&
	(card.status === "pending" || card.status === "expired");

const isTapAnswer = (value: string | undefined): value is TapAnswer =>
	value === "lighter" || value === "still_here" || value === "heavier";

const asReplyCard = async (
	ctx: QueryCtx,
	card: Doc<"follow_up_cards">,
	now: number
): Promise<ReplyCard> => ({
	text: await heldCardText(ctx, card, now),
	...(card.compoundingDomain && { domain: card.compoundingDomain }),
	...(card.status === "resolved" &&
		isTapAnswer(card.userResponse) && { answer: card.userResponse }),
});

async function hasNextStep(
	ctx: QueryCtx,
	card: Doc<"follow_up_cards">,
	now: number
): Promise<boolean> {
	const given =
		card.anchorAnswer ??
		(isTapAnswer(card.userResponse) ? card.userResponse : undefined);
	if (
		!given ||
		card.status !== "resolved" ||
		isCarefulCheckIn(card.tier, card)
	) {
		return false;
	}
	return (await memoryNextStep(ctx, card, given, now)) !== null;
}

const isLinkOf = (
	identity: Doc<"channel_identities"> | null,
	linkedAt: number
): identity is Doc<"channel_identities"> =>
	identity !== null && isLive(identity) && identity.linkedAt === linkedAt;

const keptSince = (identity: Doc<"channel_identities">, since?: number) =>
	since === undefined ||
	[identity.historyClearedAt, identity.lastCrisisAt].every(
		(at) => at === undefined || at < since
	);

export const isCurrentLink = internalQuery({
	args: {
		identityId: v.id("channel_identities"),
		linkedAt: v.number(),
		since: v.optional(v.number()),
	},
	handler: async (ctx, args) => {
		const identity = await ctx.db.get("channel_identities", args.identityId);
		return isLinkOf(identity, args.linkedAt) && keptSince(identity, args.since);
	},
	returns: v.boolean(),
});

const recentTurns = (identity: Doc<"channel_identities">, now: number) =>
	(identity.recentTurns ?? []).filter((t) => t.at > now - TURNS_TTL_MS);

export const replyContext = internalQuery({
	args: {
		cardId: v.optional(v.id("follow_up_cards")),
		identityId: v.id("channel_identities"),
		linkedAt: v.number(),
		/** The action's clock: a query never reads its own. */
		now: v.number(),
	},
	handler: async (ctx, args) => {
		const identity = await ctx.db.get("channel_identities", args.identityId);
		if (!isLinkOf(identity, args.linkedAt)) {
			return null;
		}
		const profile = await ctx.db.get(
			"emotional_profiles",
			identity.emotionalProfileId
		);
		if (!profile) {
			return null;
		}
		const tapped = args.cardId
			? await ctx.db.get("follow_up_cards", args.cardId)
			: null;
		const card =
			tapped?.emotionalProfileId === profile._id
				? tapped
				: await cardInView(ctx, identity);
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
			.unique();
		const { now } = args;
		const step =
			card !== null &&
			card === tapped &&
			(await hasNextStep(ctx, card, args.now));
		return {
			card: card ? await asReplyCard(ctx, card, now) : null,
			memory: (await talkPreload(ctx, profile, now, { reader: "telegram" }))
				.talkMemory,
			...(step && { nextStep: card._id }),
			reach: prefs?.notifications?.reach ?? "warm",
			recentCrisis: await telegramCrisisSince(
				ctx,
				profile._id,
				now - ESCALATION_HOLD_MS
			),
			turns: recentTurns(identity, now).map(({ role, text }) => ({
				role,
				text,
			})),
		};
	},
	returns: v.union(v.null(), contextValidator),
});

export const saveReflection = internalMutation({
	args: {
		cardId: v.id("follow_up_cards"),
		identityId: v.id("channel_identities"),
		linkedAt: v.number(),
		since: v.optional(v.number()),
		text: v.string(),
	},
	handler: async (ctx, args) => {
		const identity = await ctx.db.get("channel_identities", args.identityId);
		if (
			!(isLinkOf(identity, args.linkedAt) && keptSince(identity, args.since))
		) {
			return null;
		}
		const existing = await ctx.db
			.query("follow_up_responses")
			.withIndex("by_card", (q) => q.eq("cardId", args.cardId))
			.first();
		if (existing?.reflectionText) {
			return null;
		}
		await resolveCardCore(ctx, {
			cardId: args.cardId,
			details: {
				...(existing?.heavierChoice && {
					heavierChoice: existing.heavierChoice,
				}),
				reflectionText: args.text.slice(0, REFLECTION_MAX_LENGTH),
				shareRequested: false,
			},
			profileId: identity.emotionalProfileId,
			source: "telegram",
		});
		return null;
	},
	returns: v.null(),
});

export const rememberTurns = internalMutation({
	args: {
		identityId: v.id("channel_identities"),
		inbound: v.optional(inboundKindValidator),
		linkedAt: v.number(),
		since: v.optional(v.number()),
		turns: v.array(turnValidator),
	},
	handler: async (ctx, args) => {
		const identity = await ctx.db.get("channel_identities", args.identityId);
		if (
			!(isLinkOf(identity, args.linkedAt) && keptSince(identity, args.since))
		) {
			return null;
		}
		if (args.inbound) {
			const kind = args.inbound;
			const profileId = identity.emotionalProfileId;
			await captureOutreach(ctx, "telegram_inbound", profileId, async () => ({
				kind,
				outcome: "ai_reply",
				plan: await planOf(ctx, profileId),
			}));
		}
		const now = Date.now();
		const added = args.turns.map((t) => ({
			at: now,
			role: t.role,
			text: t.text.slice(0, TURN_MAX_CHARS),
		}));
		await ctx.db.patch("channel_identities", identity._id, {
			recentTurns: [...recentTurns(identity, now), ...added].slice(-TURNS_KEPT),
		});
		await ctx.scheduler.runAfter(
			TURNS_TTL_MS,
			internal.outreach.telegram.reply.expireTurns,
			{ identityId: identity._id }
		);
		return null;
	},
	returns: v.null(),
});

export const expireTurns = internalMutation({
	args: { identityId: v.id("channel_identities") },
	handler: async (ctx, { identityId }) => {
		const identity = await ctx.db.get("channel_identities", identityId);
		if (!identity?.recentTurns) {
			return null;
		}
		const kept = recentTurns(identity, Date.now());
		if (kept.length < identity.recentTurns.length) {
			await ctx.db.patch("channel_identities", identityId, {
				recentTurns: kept.length > 0 ? kept : undefined,
			});
		}
		return null;
	},
	returns: v.null(),
});

const capLineValidator = v.union(
	v.literal("plain"),
	v.literal("support"),
	v.literal("upsell")
);
type CapLine = Infer<typeof capLineValidator>;

const slotValidator = v.union(
	v.object({
		day: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
		kind: v.literal("reply"),
	}),
	v.object({ kind: v.literal("capped"), line: capLineValidator })
);

const HEAVIER_WINDOW_MS = 72 * 60 * 60 * 1000;

async function struggling(
	ctx: QueryCtx,
	identity: Doc<"channel_identities">,
	cardId: Id<"follow_up_cards"> | undefined,
	now: number
): Promise<boolean> {
	const profileId = identity.emotionalProfileId;
	const tapped = cardId ? await ctx.db.get("follow_up_cards", cardId) : null;
	const card =
		tapped?.emotionalProfileId === profileId
			? tapped
			: await cardInView(ctx, identity);
	const current = card !== null && (card === tapped || isCardOpen(card));
	if (
		card &&
		((current && (card.tier !== "standard" || card.escalationDerived)) ||
			(card.userResponse === "heavier" &&
				(card.resolvedAt ?? 0) > now - HEAVIER_WINDOW_MS))
	) {
		return true;
	}
	return (
		(await openEscalationCard(ctx, profileId, now)) !== null ||
		(await escalatedRecently(ctx, profileId, now))
	);
}

export const takeReplySlot = internalMutation({
	args: {
		cardId: v.optional(v.id("follow_up_cards")),
		elevated: v.boolean(),
		heavier: v.boolean(),
		identityId: v.id("channel_identities"),
		inbound: v.optional(inboundKindValidator),
		linkedAt: v.number(),
		support: v.optional(v.boolean()),
	},
	handler: async (ctx, args) => {
		const identity = await ctx.db.get("channel_identities", args.identityId);
		if (!isLinkOf(identity, args.linkedAt)) {
			return null;
		}
		const profile = await ctx.db.get(
			"emotional_profiles",
			identity.emotionalProfileId
		);
		if (!profile) {
			return null;
		}
		const now = Date.now();
		const day = localDayKey(now, await profileTimezone(ctx, profile));
		const today = (row: Doc<"channel_identities">) => {
			const counted = row.replyCount;
			return counted?.day === day && counted.emotionalProfileId === profile._id
				? counted.count
				: 0;
		};
		let used = 0;
		for (const row of await identitiesOf(ctx, profile._id, "telegram")) {
			used += today(row);
		}
		const plus = await hasPremium(ctx, profile);
		if (used < DAILY_REPLY_CAP[plus ? "plus" : "free"]) {
			await ctx.db.patch("channel_identities", identity._id, {
				replyCount: {
					count: today(identity) + 1,
					day,
					emotionalProfileId: profile._id,
				},
			});
			return {
				day,
				emotionalProfileId: profile._id,
				kind: "reply" as const,
			};
		}
		if (args.inbound) {
			await captureOutreach(ctx, "telegram_inbound", profile._id, {
				kind: args.inbound,
				outcome: "cap_reached",
				plan: plus ? "plus" : "free",
			});
		}
		const isStruggling =
			args.elevated ||
			args.heavier ||
			args.support === true ||
			(await struggling(ctx, identity, args.cardId, now));
		let line: CapLine = "upsell";
		if (isStruggling) {
			line = "support";
		} else if (plus) {
			line = "plain";
		}
		return { kind: "capped" as const, line };
	},
	returns: v.union(v.null(), slotValidator),
});

export const returnReplySlot = internalMutation({
	args: {
		day: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
		identityId: v.id("channel_identities"),
	},
	handler: async (ctx, { day, emotionalProfileId, identityId }) => {
		const identity = await ctx.db.get("channel_identities", identityId);
		const counted = identity?.replyCount;
		if (
			identity &&
			counted &&
			counted.day === day &&
			counted.emotionalProfileId === emotionalProfileId &&
			counted.count > 0
		) {
			await ctx.db.patch("channel_identities", identityId, {
				replyCount: { ...counted, count: counted.count - 1 },
			});
		}
		return null;
	},
	returns: v.null(),
});

const worse = (a: BurstLevel, b: BurstLevel): BurstLevel => {
	const order: BurstLevel[] = ["none", "gentle", "elevated"];
	return order.indexOf(a) >= order.indexOf(b) ? a : b;
};

function doneScreening(
	identity: Doc<"channel_identities">
): Pick<Doc<"channel_identities">, "screening"> {
	const held = identity.screening;
	return {
		screening:
			held && held.count > 1 && held.until > Date.now()
				? { ...held, count: held.count - 1 }
				: undefined,
	};
}

export const noteScreening = internalMutation({
	args: { identityId: v.id("channel_identities"), linkedAt: v.number() },
	handler: async (ctx, args) => {
		const identity = await ctx.db.get("channel_identities", args.identityId);
		if (!isLinkOf(identity, args.linkedAt)) {
			return null;
		}
		const now = Date.now();
		const held = identity.screening;
		const count = held && held.until > now ? held.count : 0;
		await ctx.db.patch("channel_identities", identity._id, {
			screening: { count: count + 1, until: now + SCREEN_HOLD_MS },
		});
		return null;
	},
	returns: v.null(),
});

export const endScreening = internalMutation({
	args: { identityId: v.id("channel_identities") },
	handler: async (ctx, { identityId }) => {
		const identity = await ctx.db.get("channel_identities", identityId);
		if (identity?.screening) {
			await ctx.db.patch(
				"channel_identities",
				identityId,
				doneScreening(identity)
			);
		}
		return null;
	},
	returns: v.null(),
});

export const queueText = internalMutation({
	args: {
		chatId: v.string(),
		identityId: v.id("channel_identities"),
		level: burstLevelValidator,
		linkedAt: v.number(),
		receivedAt: v.number(),
		since: v.optional(v.number()),
		support: v.boolean(),
		text: v.string(),
	},
	handler: async (ctx, args) => {
		const identity = await ctx.db.get("channel_identities", args.identityId);
		if (!isLinkOf(identity, args.linkedAt)) {
			return null;
		}
		if (!keptSince(identity, args.since)) {
			await ctx.db.patch(
				"channel_identities",
				identity._id,
				doneScreening(identity)
			);
			return null;
		}
		const waiting =
			identity.pendingBurst?.linkedAt === args.linkedAt
				? identity.pendingBurst
				: undefined;
		const dueAt = Math.max(
			args.receivedAt + BURST_WAIT_MS,
			waiting?.dueAt ?? 0
		);
		const held = waiting?.texts ?? [];
		const heldArrivals =
			waiting?.arrivals?.length === held.length
				? waiting.arrivals
				: held.map(() => 0);
		const later = heldArrivals.findIndex((at) => at > args.receivedAt);
		const place = later === -1 ? held.length : later;
		const texts = [...held.slice(0, place), args.text, ...held.slice(place)];
		const arrivals = [
			...heldArrivals.slice(0, place),
			args.receivedAt,
			...heldArrivals.slice(place),
		];
		await ctx.db.patch("channel_identities", identity._id, {
			...doneScreening(identity),
			pendingBurst: {
				arrivals: arrivals.slice(-BURST_MAX_TEXTS),
				dueAt,
				level: waiting ? worse(waiting.level, args.level) : args.level,
				linkedAt: args.linkedAt,
				support: (waiting?.support ?? false) || args.support,
				texts: texts.slice(-BURST_MAX_TEXTS),
			},
		});
		if (dueAt !== waiting?.dueAt) {
			await ctx.scheduler.runAt(
				Math.max(dueAt, Date.now()),
				internal.outreach.telegram.reply.answerBurst,
				{
					chatId: args.chatId,
					dueAt,
					identityId: identity._id,
					linkedAt: args.linkedAt,
				}
			);
		}
		return null;
	},
	returns: v.null(),
});

export const takeBurst = internalMutation({
	args: {
		dueAt: v.number(),
		identityId: v.id("channel_identities"),
		linkedAt: v.number(),
	},
	handler: async (ctx, args) => {
		const identity = await ctx.db.get("channel_identities", args.identityId);
		const burst = identity?.pendingBurst;
		if (!(identity && burst) || burst.dueAt !== args.dueAt) {
			return null;
		}
		const now = Date.now();
		const held = identity.screening;
		if (held && held.count > 0 && held.until > now) {
			return { waitUntil: Math.min(held.until, now + BURST_RECHECK_MS) };
		}
		await ctx.db.patch("channel_identities", identity._id, {
			pendingBurst: undefined,
		});
		return isLinkOf(identity, args.linkedAt) && burst.linkedAt === args.linkedAt
			? { burst }
			: null;
	},
	returns: v.union(
		v.null(),
		v.object({ burst: pendingBurstValidator }),
		v.object({ waitUntil: v.number() })
	),
});

export const answerBurst = internalAction({
	args: {
		chatId: v.string(),
		dueAt: v.number(),
		identityId: v.id("channel_identities"),
		linkedAt: v.number(),
	},
	handler: async (ctx, args) => {
		const since = Date.now();
		const taken = await ctx.runMutation(
			internal.outreach.telegram.reply.takeBurst,
			{
				dueAt: args.dueAt,
				identityId: args.identityId,
				linkedAt: args.linkedAt,
			}
		);
		if (!taken) {
			return null;
		}
		const { burst, waitUntil } = taken;
		if (!burst) {
			if (waitUntil !== undefined) {
				await ctx.scheduler.runAt(
					waitUntil,
					internal.outreach.telegram.reply.answerBurst,
					args
				);
			}
			return null;
		}
		const whole = burst.texts.join("\n");
		const text = whole.slice(-TEXT_MAX_CHARS);
		const trigger = { kind: "text" as const, text };
		const job: ReplyJob = {
			chatId: args.chatId,
			claimedAt: since,
			identityId: args.identityId,
			linkedAt: args.linkedAt,
			trigger,
		};
		const progress: Progress = { sent: false, support: burst.support };
		await guarded(ctx, job, progress, async () => {
			await typing(args.chatId);
			let { level, support } = burst;
			if (burst.texts.length > 1) {
				const safety = await screen(whole);
				if (safety.level === "crisis") {
					progress.sent = true;
					await answerCrisis(ctx, job, trigger, safety.peak);
					return;
				}
				level = worse(level, safety.level);
				support ||= safety.support;
				progress.support = support;
			}
			await writeAndSend(
				ctx,
				job,
				progress,
				{
					elevated: level === "elevated",
					heavier: false,
					open: false,
					person: text,
					support,
					trigger: { kind: "text", level, text },
				},
				since
			);
		});
		return null;
	},
	returns: v.null(),
});

const crisisTriggerValidator = v.object({
	triggerConfidence: v.number(),
	triggerEvidence: v.string(),
	triggerType: triggerTypeValidator,
});

const UNKNOWN_TRIGGER = {
	triggerConfidence: 0,
	triggerEvidence: "Safeguard crisis verdict without a named trigger.",
	triggerType: "implicit_risk_language",
} as const;

const crisisTriggerOf = (peak: TalkPeak | undefined) =>
	peak
		? {
				triggerConfidence: peak.triggerConfidence,
				triggerEvidence: peak.triggerEvidence,
				triggerType: peak.triggerType,
			}
		: UNKNOWN_TRIGGER;

function presented(contacts: CrisisContacts | null): Resource[] {
	if (!contacts) {
		return [
			{
				label: FIND_A_HELPLINE_BUTTON,
				priority: 1,
				source: "online_resource",
				type: "url",
				value: IASP_DIRECTORY_URL,
			},
		];
	}
	return [
		{
			label: "Emergency number",
			priority: 1,
			source: "crisis_line",
			type: "phone",
			value: contacts.emergencyNumber,
		},
		...contacts.helplines,
	];
}

export const recordCrisis = internalMutation({
	args: {
		identityId: v.id("channel_identities"),
		inboundEventId: v.optional(v.id("inbound_events")),
		linkedAt: v.number(),
		trigger: crisisTriggerValidator,
	},
	handler: async (ctx, args) => {
		const identity = await ctx.db.get("channel_identities", args.identityId);
		if (!isLinkOf(identity, args.linkedAt)) {
			return null;
		}
		const now = Date.now();
		await ctx.db.patch("channel_identities", identity._id, {
			...doneScreening(identity),
			lastCrisisAt: now,
			pendingBurst: undefined,
		});
		await ctx.db.patch("emotional_profiles", identity.emotionalProfileId, {
			lastTelegramCrisisAt: now,
		});
		const card = await cardInView(ctx, identity);
		const openCard =
			isCardOpen(card) &&
			card?.emotionalProfileId === identity.emotionalProfileId
				? card
				: null;
		if (openCard && !openCard.escalationDerived) {
			await ctx.db.patch("follow_up_cards", openCard._id, {
				escalationDerived: true,
			});
		}
		await raiseEscalation(ctx, {
			actionTaken: "crisis_line_presented",
			emotionalProfileId: identity.emotionalProfileId,
			resourcesPresented: presented(crisisContactsFor(identity.country)),
			source: "telegram",
			...args.trigger,
			...(args.inboundEventId && { inboundEventId: args.inboundEventId }),
			...(openCard && { followUpCardId: openCard._id }),
		});
		return { country: identity.country ?? null };
	},
	returns: v.union(
		v.null(),
		v.object({ country: v.union(v.null(), v.string()) })
	),
});

const crisisKeyboard = (contacts: CrisisContacts | null): Keyboard => [
	...(contacts
		? []
		: [[{ text: FIND_A_HELPLINE_BUTTON, url: IASP_DIRECTORY_URL }]]),
	[{ text: MORE_SUPPORT_BUTTON, url: appLink("support") }],
	[{ text: OPEN_XOLACE_BUTTON, url: appLink("app") }],
];

async function answerCrisis(
	ctx: ActionCtx,
	job: ReplyJob,
	trigger: Extract<ReplyJob["trigger"], { kind: "text" }>,
	peak: TalkPeak | undefined
): Promise<void> {
	const record = {
		identityId: job.identityId,
		linkedAt: job.linkedAt,
		trigger: crisisTriggerOf(peak),
		...(trigger.inboundEventId && {
			inboundEventId: trigger.inboundEventId,
		}),
	};
	let country: string | null = null;
	let recordFailed = false;
	try {
		const recorded = await ctx.runMutation(
			internal.outreach.telegram.reply.recordCrisis,
			record
		);
		if (!recorded) {
			return;
		}
		({ country } = recorded);
	} catch (error) {
		console.error("[telegram] recording a crisis failed", error);
		recordFailed = true;
	}
	const { chatId, identityId, linkedAt } = job;
	await sendCrisisReply(ctx, { chatId, country, identityId, linkedAt }, 1);
	if (recordFailed) {
		await ctx.scheduler.runAfter(
			0,
			internal.outreach.telegram.reply.recordCrisis,
			record
		);
	}
}

const CRISIS_SEND_ATTEMPTS = 3;
const CRISIS_RETRY_MS = 2 * SECOND_MS;
const SERVER_ERROR = 500;

const crisisSendValidator = v.object({
	chatId: v.string(),
	country: v.union(v.null(), v.string()),
	identityId: v.id("channel_identities"),
	linkedAt: v.number(),
});
type CrisisSend = Infer<typeof crisisSendValidator>;

function crisisRetryMs(error: unknown, attempt: number): number | null {
	if (attempt >= CRISIS_SEND_ATTEMPTS) {
		return null;
	}
	if (!(error instanceof TelegramApiError)) {
		return CRISIS_RETRY_MS * attempt;
	}
	if (error.errorCode === TOO_MANY_REQUESTS) {
		return (error.retryAfter ?? 1) * SECOND_MS;
	}
	if (error.errorCode === undefined || error.errorCode >= SERVER_ERROR) {
		return CRISIS_RETRY_MS * attempt;
	}
	return null;
}

async function sendCrisisReply(
	ctx: ActionCtx,
	crisis: CrisisSend,
	attempt: number
): Promise<void> {
	const contacts = crisisContactsFor(crisis.country);
	let outcome: SendOutcome;
	try {
		outcome = await trySend(
			ctx,
			crisis,
			crisisReply(contacts),
			crisisKeyboard(contacts),
			undefined,
			{ keep: true }
		);
	} catch (error) {
		outcome = { error };
	}
	if (typeof outcome !== "object") {
		return;
	}
	const retryMs = crisisRetryMs(outcome.error, attempt);
	if (retryMs === null) {
		console.error(
			`[telegram] crisis reply not sent after ${attempt} tries`,
			outcome.error
		);
		return;
	}
	console.warn("[telegram] crisis reply not sent; trying again", outcome.error);
	await ctx.scheduler.runAfter(
		retryMs,
		internal.outreach.telegram.reply.retryCrisisReply,
		{ attempt: attempt + 1, crisis }
	);
}

export const retryCrisisReply = internalAction({
	args: { attempt: v.number(), crisis: crisisSendValidator },
	handler: async (ctx, { attempt, crisis }) => {
		await sendCrisisReply(ctx, crisis, attempt);
		return null;
	},
	returns: v.null(),
});

function keyboardOf(buttons: {
	open: boolean;
	plus?: boolean;
	step?: Id<"follow_up_cards">;
	support: boolean;
}): Keyboard {
	const rows: Keyboard = [];
	if (buttons.plus) {
		rows.push([{ text: GET_PLUS_BUTTON, url: appLink("plus") }]);
	}
	if (buttons.support) {
		rows.push([{ text: SUPPORT_RESOURCES_BUTTON, url: appLink("support") }]);
	}
	if (buttons.step) {
		rows.push([{ text: NEXT_STEP_BUTTON, url: nextStepLink(buttons.step) }]);
	} else if (buttons.open) {
		rows.push([{ text: OPEN_XOLACE_BUTTON, url: appLink("app") }]);
	}
	return rows;
}

async function sendReply(
	ctx: ActionCtx,
	job: ReplyJob,
	text: string,
	keyboard: Keyboard,
	since?: number
): Promise<boolean> {
	const outcome = await trySend(ctx, job, text, keyboard, since);
	if (typeof outcome === "object") {
		console.error("Telegram reply failed", outcome.error);
		return false;
	}
	return outcome === "sent";
}

type SendOutcome = "sent" | "not_sent" | { error: unknown };

async function trySend(
	ctx: ActionCtx,
	job: Pick<ReplyJob, "chatId" | "identityId" | "linkedAt">,
	text: string,
	keyboard: Keyboard,
	since?: number,
	{ keep = false }: { keep?: boolean } = {}
): Promise<SendOutcome> {
	const { chatId, identityId, linkedAt } = job;
	const current = await ctx.runQuery(
		internal.outreach.telegram.reply.isCurrentLink,
		{ identityId, linkedAt, ...(since !== undefined && { since }) }
	);
	if (!current) {
		return "not_sent";
	}
	const sentSince = since ?? Date.now();
	let messageId: string;
	try {
		const message = await botApi.sendMessage({
			chat_id: chatId,
			protect_content: true,
			text,
			...(keyboard.length > 0 && {
				reply_markup: { inline_keyboard: keyboard },
			}),
		});
		messageId = String(message.message_id);
	} catch (error) {
		if (error instanceof TelegramApiError && error.errorCode === FORBIDDEN) {
			await ctx.runMutation(
				internal.outreach.telegram.lifecycle.markUnreachable,
				{ chatId, linkedAt }
			);
			return "not_sent";
		}
		return { error };
	}
	try {
		await ctx.runMutation(internal.outreach.telegram.lifecycle.recordSent, {
			chatId,
			forLink: true,
			messageId,
			...(!keep && { sentSince }),
		});
	} catch (error) {
		console.error("[telegram] noting a sent reply failed", error);
	}
	return "sent";
}

async function typing(chatId: string): Promise<void> {
	try {
		await botApi.sendChatAction({ action: "typing", chat_id: chatId });
	} catch {
		// Nothing to do: the reply still goes.
	}
}

async function screen(text: string) {
	const verdict = await checkWordsSafety(text);
	const safe = verdict.level === "none" || verdict.level === "gentle";
	return {
		keepable: safe && !verdict.unavailable,
		level: verdict.level,
		peak: verdict.peak,
		support: !safe || verdict.unavailable,
	};
}

export async function respond(ctx: ActionCtx, job: ReplyJob): Promise<void> {
	const progress: Progress = { sent: false, support: false };
	const { trigger } = job;
	await guarded(ctx, job, progress, () =>
		trigger.kind === "tap"
			? replyToTap(ctx, job, trigger, progress)
			: receiveText(ctx, job, trigger, progress)
	);
}

interface Progress {
	sent: boolean;
	support: boolean;
}

async function guarded(
	ctx: ActionCtx,
	job: ReplyJob,
	progress: Progress,
	work: () => Promise<void>
): Promise<void> {
	try {
		await work();
	} catch (error) {
		console.error("[telegram] reply failed", error);
		if (!progress.sent) {
			await sendFailureLine(ctx, job, progress.support);
		}
	}
}

async function sendFailureLine(
	ctx: ActionCtx,
	job: ReplyJob,
	support: boolean
): Promise<void> {
	let keyboard: Keyboard = [];
	try {
		keyboard = keyboardOf({ open: true, support });
	} catch (error) {
		console.error("[telegram] no app link for the failure line", error);
	}
	await sendReply(ctx, job, REPLY_FAILED, keyboard, job.claimedAt);
}

async function replyToTap(
	ctx: ActionCtx,
	job: ReplyJob,
	trigger: Extract<ReplyJob["trigger"], { kind: "tap" }>,
	progress: Progress
): Promise<void> {
	await typing(job.chatId);
	const heavier = trigger.answer === "heavier";
	progress.support = heavier;
	await writeAndSend(
		ctx,
		job,
		progress,
		{
			cardId: trigger.cardId,
			elevated: false,
			heavier,
			open: heavier,
			person: `Tapped: ${ANSWER_BUTTONS[trigger.answer]}`,
			support: heavier,
			trigger: { answer: trigger.answer, kind: "tap" },
		},
		job.claimedAt
	);
}

async function receiveText(
	ctx: ActionCtx,
	job: ReplyJob,
	trigger: Extract<ReplyJob["trigger"], { kind: "text" }>,
	progress: Progress
): Promise<void> {
	const { chatId, identityId, linkedAt } = job;
	const since = job.claimedAt ?? Date.now();
	await ctx.runMutation(internal.outreach.telegram.reply.noteScreening, {
		identityId,
		linkedAt,
	});
	await typing(chatId);
	let safety: Awaited<ReturnType<typeof screen>>;
	try {
		safety = await screen(trigger.text);
	} catch (error) {
		await ctx.runMutation(internal.outreach.telegram.reply.endScreening, {
			identityId,
		});
		throw error;
	}
	progress.support = safety.support;
	if (safety.level === "crisis") {
		progress.sent = true;
		await answerCrisis(ctx, job, trigger, safety.peak);
		return;
	}
	const text = trigger.text.slice(0, TEXT_MAX_CHARS);
	if (trigger.reflectionCardId && safety.keepable) {
		await ctx.runMutation(internal.outreach.telegram.reply.saveReflection, {
			cardId: trigger.reflectionCardId,
			identityId,
			linkedAt,
			since,
			text,
		});
	}
	await ctx.runMutation(internal.outreach.telegram.reply.queueText, {
		chatId,
		identityId,
		level: safety.level,
		linkedAt,
		receivedAt: trigger.receivedAt ?? Date.now(),
		since,
		support: safety.support,
		text,
	});
	progress.sent = true;
}

interface Turn {
	cardId?: Id<"follow_up_cards">;
	elevated: boolean;
	heavier: boolean;
	open: boolean;
	person: string;
	support: boolean;
	trigger: ReplyTrigger;
}

function capLine(line: CapLine) {
	return {
		keyboard: keyboardOf({
			open: true,
			plus: line === "upsell",
			support: line === "support",
		}),
		text: line === "upsell" ? CAP_UPSELL : CAP_REPLY,
	};
}

async function writeAndSend(
	ctx: ActionCtx,
	job: ReplyJob,
	progress: Progress,
	turn: Turn,
	began?: number
): Promise<void> {
	const { identityId, linkedAt } = job;
	const since = began ?? Date.now();
	const send = async (text: string, keyboard: Keyboard, from?: number) => {
		progress.sent = true;
		return await sendReply(ctx, job, text, keyboard, from);
	};
	const slot = await ctx.runMutation(
		internal.outreach.telegram.reply.takeReplySlot,
		{
			elevated: turn.elevated,
			heavier: turn.heavier,
			identityId,
			inbound: turn.trigger.kind,
			linkedAt,
			support: turn.support,
			...(turn.cardId && { cardId: turn.cardId }),
		}
	);
	if (!slot) {
		return;
	}
	if (slot.kind === "capped") {
		const { keyboard, text } = capLine(slot.line);
		await send(text, keyboard, since);
		return;
	}
	let givenBack = false;
	const giveBack = async () => {
		if (givenBack) {
			return;
		}
		givenBack = true;
		await ctx.runMutation(internal.outreach.telegram.reply.returnReplySlot, {
			day: slot.day,
			emotionalProfileId: slot.emotionalProfileId,
			identityId,
		});
	};

	const { open, support } = turn;
	let written: string | null;
	let delivered: boolean;
	try {
		const context = await ctx.runQuery(
			internal.outreach.telegram.reply.replyContext,
			{
				identityId,
				linkedAt,
				now: Date.now(),
				...(turn.cardId && { cardId: turn.cardId }),
			}
		);
		if (!context) {
			await giveBack();
			return;
		}
		written = await writeReply({
			card: context.card,
			memory: context.memory,
			reach: context.reach,
			recentCrisis: context.recentCrisis,
			resources: support,
			trigger: turn.trigger,
			turns: context.turns satisfies ReplyTurn[],
		});
		const step = context.nextStep;
		if (written === null) {
			await giveBack();
			await send(
				REPLY_FAILED,
				keyboardOf({ open: true, step, support }),
				since
			);
			return;
		}
		delivered = await send(written, keyboardOf({ open, step, support }), since);
	} catch (error) {
		await giveBack();
		throw error;
	}
	if (!delivered) {
		await giveBack();
		return;
	}
	await ctx.runMutation(internal.outreach.telegram.reply.rememberTurns, {
		identityId,
		inbound: turn.trigger.kind,
		linkedAt,
		since,
		turns: [
			{ role: "person", text: turn.person },
			{ role: "xolace", text: written },
		],
	});
}

export const reflectionWindow = (
	answer: TapAnswer,
	cardId: Id<"follow_up_cards">,
	now: number
) =>
	answer === "lighter"
		? { cardId, until: now + REFLECTION_WINDOW_MS }
		: undefined;
