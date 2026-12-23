import {
	vResultValidator,
	vWorkflowId,
	type WorkflowId,
} from "@convex-dev/workflow";
import { paginationOptsValidator } from "convex/server";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "./_generated/server";
import { writeFollowUpCard } from "./ai/followUpCard";
import {
	buildFollowUpCardPrompt,
	fallbackFollowUpCard,
} from "./ai/prompts/followUpCardWriter";
import {
	compoundingFor,
	type StretchRef,
	spendStretch,
} from "./compounding/stretches";
import { anchorAnswerValidator } from "./followUps/anchors";
import {
	cancelFollowUpWorkflow,
	startFollowUpCadence,
	workflow,
} from "./followUps/cadence";
import { purgeCard } from "./followUps/erasure";
import { returnsOnOpen } from "./followUps/eventCheckIn";
import { queueFit } from "./followUps/nextStep";
import { nudgeCard } from "./followUps/nudge";
import {
	resolveCardCore,
	resolveOutcomeValidator,
	userResponseValidator,
} from "./followUps/resolve";
import { queueRewrite } from "./followUps/rewrite";
import { endExperiment } from "./kits/experimentCard";
import { openExperiment } from "./kits/stressExperiment";
import { requireAuth } from "./lib/auth";
import {
	followUpCadence,
	followUpTier,
	isCardWaiting,
	minReturnGapForTier,
	shouldEmitReturn,
	shouldReshowShownCard,
	shouldSupersede,
	WAITING_CARD_LIFETIME_MS,
} from "./lib/followUpCadence";
import { hasPremium } from "./lib/premium";
import { clientNow, queryNowArg } from "./lib/queryClock";
import { domainOf } from "./lib/understandingVocab";
import {
	domainValidator,
	type safeguardLevelValidator,
} from "./lib/validators";
import { extractionOf } from "./memory/readMarks";
import { collapseCard } from "./outreach/telegram/checkIn";
import schema from "./schema";

const MAX_CARD_CHARS = 200;

export const ACTIVE_STATUSES = new Set<Doc<"follow_up_cards">["status"]>([
	"pending",
	"ready",
	"shown",
]);

/** The return: a pending card is ready, and its workflow's nudges stop. */
async function returnTo(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">
): Promise<void> {
	await ctx.db.patch("follow_up_cards", card._id, {
		readyAt: Date.now(),
		status: "ready",
	});
	await cancelFollowUpWorkflow(ctx, card.workflowId);
	if (card.stressExperiment) {
		// Left unopened, it still ends (#1251): one is open at a time.
		await ctx.scheduler.runAfter(
			WAITING_CARD_LIFETIME_MS,
			internal.kits.experimentCard.lapse,
			{ cardId: card._id }
		);
	}
}

// @convex-dev/workflow refuses to replay the handler while ANY journal step is
// in progress, so racing a long-lived `awaitEvent` against a `sleep` deadlocks
// the workflow the moment the sleep fires.
export const followUpWorkflow = workflow
	.define({
		args: {
			emotionalProfileId: v.id("emotional_profiles"),
			expiryMs: v.number(),
			// Unread; kept for workflows already running with it.
			sessionId: v.optional(v.id("sessions")),
			stage1Ms: v.number(),
			stage2Ms: v.number(),
		},
	})
	.handler(async (step, args): Promise<void> => {
		const { workflowId } = step;

		await step.sleep(args.stage1Ms, { name: "stage1" });
		await step.runMutation(internal.followUps.sendFollowUpNudge, {
			workflowId,
		});

		await step.sleep(args.stage2Ms, { name: "stage2" });
		await step.runMutation(internal.followUps.sendFollowUpNudge, {
			workflowId,
		});

		await step.sleep(args.expiryMs, { name: "expiry" });
		await step.runMutation(internal.followUps.markCardExpired, { workflowId });
	});

interface StartContextSignals {
	confirmationState: string | null;
	granularLabel: string | null;
	intensity: number | null;
	primaryEmotion: string | null;
	safeguardLevel: Infer<typeof safeguardLevelValidator> | null;
}

const stretchRefValidator = v.object({
	domain: domainValidator,
	stretchStartedAt: v.number(),
});

async function compoundingFollowUp(
	ctx: QueryCtx,
	session: Doc<"sessions">,
	metadata: Doc<"emotional_metadata"> | null,
	now: number
): Promise<StretchRef | null> {
	if (session.state !== "completed" || session.kept === false || !metadata) {
		return null;
	}
	const levels = [metadata.safeguardLevel, session.safeguardLevel];
	if (levels.some((l) => l === "elevated" || l === "crisis")) {
		return null;
	}
	const profile = await ctx.db.get(
		"emotional_profiles",
		session.emotionalProfileId
	);
	if (!(profile && (await hasPremium(ctx, profile).catch(() => false)))) {
		return null;
	}
	const touched = new Set(metadata.thematicTags.map(domainOf));
	const top = (await compoundingFor(ctx, profile._id, { now })).find(
		(c) => c.state === "compounding" && !c.followUpUsed && touched.has(c.domain)
	);
	return top ? { domain: top.domain, stretchStartedAt: top.startedAt } : null;
}

interface StartContext {
	cardCtx: {
		mirrorText: string | null;
		followUpReason: string | null;
		primaryEmotion: string | null;
		granularLabel: string | null;
		gaveUp: boolean;
	};
	compounding: StretchRef | null;
	compoundingOnly: boolean;
	emotionalProfileId: Id<"emotional_profiles">;
	escalationDerived: boolean;
	signals: StartContextSignals;
}

export const getStartContext = internalQuery({
	args: {
		now: queryNowArg,
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args): Promise<StartContext | null> => {
		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session) {
			return null;
		}
		if (session.followUpWorkflowId) {
			return null;
		}

		const metadata: Doc<"emotional_metadata"> | null = await ctx.runQuery(
			internal.understanding.getUnderstanding,
			{ sessionId: args.sessionId }
		);
		const compounding = await compoundingFollowUp(
			ctx,
			session,
			metadata,
			clientNow(args.now)
		);
		if (session.requiresFollowUp !== true && !compounding) {
			return null;
		}

		const gaveUp = session.confirmationState === "gave_up";
		const escalationDerived = session.escalationTriggered === true;

		const signals: StartContextSignals = {
			confirmationState: session.confirmationState ?? null,
			granularLabel: metadata?.granularLabel ?? null,
			intensity: metadata?.intensity ?? null,
			primaryEmotion: metadata?.primaryEmotion ?? null,
			safeguardLevel: session.safeguardLevel ?? null,
		};

		return {
			cardCtx: {
				followUpReason: metadata?.followUpReason ?? null,
				gaveUp,
				granularLabel: metadata?.granularLabel ?? null,
				mirrorText: gaveUp ? null : (session.mirrorText ?? null),
				primaryEmotion: metadata?.primaryEmotion ?? null,
			},
			compounding,
			compoundingOnly: session.requiresFollowUp !== true,
			emotionalProfileId: session.emotionalProfileId,
			escalationDerived,
			signals,
		};
	},
});

export const startFollowUpWorkflow = internalAction({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args) => {
		const start = await ctx.runQuery(internal.followUps.getStartContext, {
			now: Date.now(),
			sessionId: args.sessionId,
		});
		if (!start) {
			return;
		}

		const tier = start.compoundingOnly
			? "standard"
			: followUpTier(start.signals);

		const semanticProfile =
			tier === "acute"
				? null
				: (
						await ctx.runQuery(internal.memory.gate.readForTurn, {
							now: Date.now(),
							profileId: start.emotionalProfileId,
							reader: "followUp",
						})
					).profile;

		let cardText: string;
		try {
			const prompt = buildFollowUpCardPrompt({
				compoundingDomain: start.compounding?.domain ?? null,
				followUpReason: start.cardCtx.followUpReason,
				gaveUp: start.cardCtx.gaveUp,
				granularLabel: start.cardCtx.granularLabel,
				mirrorText: start.cardCtx.mirrorText,
				primaryEmotion: start.cardCtx.primaryEmotion,
				semanticProfile,
				tier,
			});

			const raw = (await writeFollowUpCard(prompt))
				.trim()
				.replace(/^["']|["']$/g, "");
			cardText =
				raw && raw.length <= MAX_CARD_CHARS ? raw : fallbackFollowUpCard(tier);
		} catch (err) {
			console.error("[followUpCard] Haiku failed; using fallback card", {
				message: err instanceof Error ? err.message : String(err),
				sessionId: args.sessionId,
			});
			cardText = fallbackFollowUpCard(tier, start.compounding?.domain);
		}

		await ctx.runMutation(internal.followUps.createAndStart, {
			cardText,
			emotionalProfileId: start.emotionalProfileId,
			escalationDerived: start.escalationDerived,
			sessionId: args.sessionId,
			signals: start.signals,
			...(start.compounding ? { compounding: start.compounding } : {}),
		});
	},
});

export const createAndStart = internalMutation({
	args: {
		cardText: v.string(),
		compounding: v.optional(stretchRefValidator),
		emotionalProfileId: v.id("emotional_profiles"),
		escalationDerived: v.boolean(),
		sessionId: v.id("sessions"),
		signals: v.object({
			confirmationState: v.union(v.string(), v.null()),
			granularLabel: v.union(v.string(), v.null()),
			intensity: v.union(v.number(), v.null()),
			primaryEmotion: v.union(v.string(), v.null()),
			safeguardLevel: v.union(
				v.literal("none"),
				v.literal("gentle"),
				v.literal("elevated"),
				v.literal("crisis"),
				v.null()
			),
		}),
	},
	handler: async (ctx, args) => {
		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session || session.followUpWorkflowId) {
			return null;
		}

		const compoundingOnly = session.requiresFollowUp !== true;
		if (compoundingOnly && !args.compounding) {
			return null;
		}
		const cadence = followUpCadence(compoundingOnly ? {} : args.signals);
		const newTier = cadence.tier;

		const active = await getActiveCardForProfile(ctx, args.emotionalProfileId);
		if (active && !shouldSupersede(newTier, active.tier)) {
			return null;
		}
		const spent =
			!!args.compounding &&
			(await spendStretch(
				ctx,
				args.emotionalProfileId,
				args.compounding,
				"followUpStartedAt"
			));
		if (compoundingOnly && !spent) {
			return null;
		}
		const cardText =
			args.compounding && !spent
				? fallbackFollowUpCard(newTier)
				: args.cardText;
		if (active) {
			if (active.workflowId) {
				await workflow.cancel(ctx, active.workflowId);
			}
			await ctx.db.patch("follow_up_cards", active._id, {
				status: "superseded",
			});
			await collapseCard(ctx, active._id);
		}

		const workflowId = await startFollowUpCadence(
			ctx,
			args.emotionalProfileId,
			cadence,
			args.sessionId
		);

		await ctx.db.insert("follow_up_cards", {
			cardText,
			emotionalProfileId: args.emotionalProfileId,
			escalationDerived: args.escalationDerived,
			sessionId: args.sessionId,
			tier: newTier,
			workflowId,
			...(spent && args.compounding
				? { compoundingDomain: args.compounding.domain }
				: {}),
			createdAt: Date.now(),
			status: "pending",
		});

		await ctx.db.patch("sessions", args.sessionId, {
			followUpWorkflowId: workflowId,
			...(compoundingOnly ? { followUpDecidedBy: "compounding" as const } : {}),
		});
		if (await extractionOf(ctx, args.sessionId)) {
			await queueRewrite(ctx, args.sessionId);
		}
		return null;
	},
});

export const markCardExpired = internalMutation({
	args: { workflowId: vWorkflowId },
	handler: async (ctx, args) => {
		const card = await getCardByWorkflow(ctx, args.workflowId);
		if (card?.status !== "pending") {
			return null;
		}
		await ctx.db.patch("follow_up_cards", card._id, { status: "expired" });
		await collapseCard(ctx, card._id);
		await endExperiment(ctx, card, { how: "lapsed" });
		return null;
	},
});

export const sendFollowUpNudge = internalMutation({
	args: { workflowId: vWorkflowId },
	handler: async (ctx, args) => {
		const card = await getCardByWorkflow(ctx, args.workflowId);
		if (card?.status !== "pending" || card.nudgeAt !== undefined) {
			return null;
		}
		await nudgeCard(ctx, card);
		return null;
	},
});

export const onFollowUpComplete = internalMutation({
	args: {
		context: v.any(),
		result: vResultValidator,
		workflowId: vWorkflowId,
	},
	handler: async (ctx, args) => {
		await workflow.cleanup(ctx, args.workflowId);
		return null;
	},
});

/**
 * Called on app open when a pending follow-up exists. Flips the card to `ready`
 * (so the check-in sheet surfaces) and cancels the cadence workflow, guarded so
 * it only fires after the gap (never in the same sitting) and only for a
 * still-pending card.
 *
 * A pending card an event check-in was sent about (#1249, `returnsOnOpen`)
 * skips the gap: the push asked them back, whether they tapped it or, on a
 * shipped build, opened Today. `cardId`, the card a tapped push or link
 * names, is that card when it carries the mark; else it changes nothing.
 */
export const markReturn = mutation({
	args: { cardId: v.optional(v.string()) },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const id = args.cardId
			? ctx.db.normalizeId("follow_up_cards", args.cardId)
			: null;
		const named = id ? await ctx.db.get("follow_up_cards", id) : null;
		const card =
			named?.emotionalProfileId === profile._id && returnsOnOpen(named)
				? named
				: await returningCard(ctx, profile._id);
		if (!card) {
			return null;
		}

		if (returnsOnOpen(card) || isDue(card, Date.now())) {
			await returnTo(ctx, card);
		}
		return null;
	},
	returns: v.null(),
});

/**
 * The card to surface on reopen, if any. A `ready` card (fresh return / nudge)
 * always surfaces. An unresolved `shown` card only re-surfaces once its re-show
 * cooldown has elapsed.
 *
 * @deprecated Shipped builds' v1 check-in only. The app reads
 * `followUps/waiting.getWaitingCard` since S4 (`DEPRECATIONS.md`).
 */
export const getReadyCard = query({
	args: { now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const ready = await ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_status", (q) =>
				q.eq("emotionalProfileId", profile._id).eq("status", "ready")
			)
			.order("desc")
			.first();

		if (ready) {
			return ready;
		}

		const shown = await ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_status", (q) =>
				q.eq("emotionalProfileId", profile._id).eq("status", "shown")
			)
			.order("desc")
			.first();

		if (
			shown &&
			shouldReshowShownCard({
				now: clientNow(args.now),
				shownAt: shown.shownAt,
			})
		) {
			return shown;
		}
		return null;
	},
});

/**
 * Stamp a card as shown when the sheet mounts. Flips `ready → shown` on the
 * first surface, and re-stamps `shownAt` when an unresolved `shown` card
 * re-surfaces after its cooldown. Any terminal status is left untouched. The
 * first showing also stamps `firstShownAt` (never re-stamped) and schedules the
 * silent 3-day expiry. A pending card an event check-in was sent about
 * (#1249) is shown from its push even when the return didn't land first: the
 * showing makes the return, so its workflow never nudges a card they've seen.
 */
export const markShown = mutation({
	args: { cardId: v.id("follow_up_cards") },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const card = await ctx.db.get("follow_up_cards", args.cardId);
		if (!card || card.emotionalProfileId !== profile._id) {
			return null;
		}
		if (returnsOnOpen(card)) {
			await returnTo(ctx, card);
		} else if (card.status !== "ready" && card.status !== "shown") {
			return null;
		}
		const now = Date.now();
		const firstShowing = card.firstShownAt === undefined;
		await ctx.db.patch("follow_up_cards", args.cardId, {
			shownAt: now,
			status: "shown",
			...(firstShowing ? { firstShownAt: now } : {}),
		});
		if (firstShowing) {
			await ctx.scheduler.runAfter(
				WAITING_CARD_LIFETIME_MS,
				internal.followUps.waiting.expireShownCard,
				{ cardId: args.cardId }
			);
		}
		await queueFit(ctx, card);
		return null;
	},
	returns: v.null(),
});

/**
 * Resolve a card with the user's response (an answer or a dismiss).
 */
export const resolveCard = mutation({
	args: {
		anchorAnswer: v.optional(anchorAnswerValidator),
		cardId: v.id("follow_up_cards"),
		response: userResponseValidator,
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		return await resolveCardCore(ctx, {
			anchorAnswer: args.anchorAnswer,
			cardId: args.cardId,
			profileId: profile._id,
			response: args.response,
			source: "app",
		});
	},
	returns: resolveOutcomeValidator,
});

const PROFILE_FOLLOWUP_LIMIT = 5;
const MAX_FOLLOWUP_LIMIT = 50;

/**
 * @deprecated No current client calls it: You's Follow-ups read `listForProfilePage` (#666).
 */
// DEPRECATED(remove-after: app >= first version with the paged Follow-ups, #666): store builds
// from before it still call this for the profile's Follow-ups section.
export const listForProfile = query({
	args: { limit: v.optional(v.number()) },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const requested = args.limit ?? PROFILE_FOLLOWUP_LIMIT;
		const effectiveLimit = Number.isFinite(requested)
			? Math.min(Math.max(1, Math.floor(requested)), MAX_FOLLOWUP_LIMIT)
			: PROFILE_FOLLOWUP_LIMIT;
		return await ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_created", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.order("desc")
			.take(effectiveLimit);
	},
});

const cardFields = schema.tables.follow_up_cards.validator.fields;
const profileCardValidator = v.object({
	_id: v.id("follow_up_cards"),
	cardText: cardFields.cardText,
	// An event check-in's card (#1249): the check-in it opens picks its
	// eyebrow and its decline from these.
	checkInKind: cardFields.checkInKind,
	createdAt: cardFields.createdAt,
	escalationDerived: cardFields.escalationDerived,
	origin: cardFields.origin,
	status: cardFields.status,
	tier: cardFields.tier,
	userResponse: cardFields.userResponse,
});

function toProfileCard(
	card: Doc<"follow_up_cards">
): Infer<typeof profileCardValidator> {
	return {
		_id: card._id,
		cardText: card.cardText,
		...(card.checkInKind && { checkInKind: card.checkInKind }),
		createdAt: card.createdAt,
		escalationDerived: card.escalationDerived,
		...(card.origin && { origin: card.origin }),
		status: card.status,
		tier: card.tier,
		userResponse: card.userResponse,
	};
}

const OPEN_GROUP_LIMIT = 20;

/**
 * Profile Follow-ups tab, pinned groups: cards waiting on the user (ready,
 * shown, superseded) and cards whose check-in hasn't come due (pending).
 * Newest first within each group.
 */
export const profileOpenCards = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const byStatus = (status: Doc<"follow_up_cards">["status"]) =>
			ctx.db
				.query("follow_up_cards")
				.withIndex("by_profile_status", (q) =>
					q.eq("emotionalProfileId", profile._id).eq("status", status)
				)
				.order("desc")
				.take(OPEN_GROUP_LIMIT);

		const [ready, shown, superseded, pending] = await Promise.all([
			byStatus("ready"),
			byStatus("shown"),
			byStatus("superseded"),
			byStatus("pending"),
		]);
		const waiting = [...ready, ...shown, ...superseded].sort(
			(a, b) => b.createdAt - a.createdAt
		);
		return {
			upcoming: pending.map(toProfileCard),
			waiting: waiting.map(toProfileCard),
		};
	},
	returns: v.object({
		upcoming: v.array(profileCardValidator),
		waiting: v.array(profileCardValidator),
	}),
});

/**
 * Profile Follow-ups tab, history: every card newest first, one page at a
 * time.
 */
export const listForProfilePage = query({
	args: { paginationOpts: paginationOptsValidator },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const result = await ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_created", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.order("desc")
			.paginate(args.paginationOpts);
		return { ...result, page: result.page.map(toProfileCard) };
	},
	returns: v.object({
		continueCursor: v.string(),
		isDone: v.boolean(),
		page: v.array(profileCardValidator),
		pageStatus: v.optional(
			v.union(
				v.literal("SplitRecommended"),
				v.literal("SplitRequired"),
				v.null()
			)
		),
		splitCursor: v.optional(v.union(v.string(), v.null())),
	}),
});

const PURGE_BATCH_SIZE = 200;
export const purgeForProfile = internalMutation({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, args) => {
		const cards = await ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_created", (q) =>
				q.eq("emotionalProfileId", args.emotionalProfileId)
			)
			.take(PURGE_BATCH_SIZE);

		for (const card of cards) {
			await purgeCard(ctx, card);
		}

		if (cards.length === PURGE_BATCH_SIZE) {
			await ctx.scheduler.runAfter(0, internal.followUps.purgeForProfile, {
				emotionalProfileId: args.emotionalProfileId,
			});
		}

		return cards.length;
	},
});

async function getCardByWorkflow(
	ctx: QueryCtx,
	workflowId: WorkflowId
): Promise<Doc<"follow_up_cards"> | null> {
	return await ctx.db
		.query("follow_up_cards")
		.withIndex("by_workflow", (q) => q.eq("workflowId", workflowId))
		.unique();
}

const ACTIVE_CARDS_READ = 10;

/**
 * The session's follow-up card still open, newest first by status. An event
 * check-in's card is never it (#1249): only its own window, or the morning
 * after's card, closes one, so a new session's card leaves it open. Nor is the
 * check-in after a kit offer (#1251), which ends by its answer or lapse.
 */
async function getActiveCardForProfile(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<Doc<"follow_up_cards"> | null> {
	for (const status of ["pending", "ready", "shown"] as const) {
		const cards = await ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_status", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId).eq("status", status)
			)
			.order("desc")
			.take(ACTIVE_CARDS_READ);
		const card = cards.find(
			(c) => c.origin !== "event_check_in" && !c.stressExperiment
		);
		if (card) {
			return card;
		}
	}
	return null;
}

/**
 * The card an app open may bring back: the session's while it's due or waiting
 * on them, else the check-in after a kit offer (#1251), which waits its turn so
 * only one comes back at a time. A session's card they never opened stays
 * `ready` for good, so one that's done waiting doesn't hold the other up.
 */
async function returningCard(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<Doc<"follow_up_cards"> | null> {
	const own = await getActiveCardForProfile(ctx, emotionalProfileId);
	const now = Date.now();
	if (own && (isDue(own, now) || isCardWaiting(own, now))) {
		return own;
	}
	return (await openExperiment(ctx, emotionalProfileId)) ?? own;
}

/** Pending, and past the gap that keeps it out of the same sitting. */
const isDue = (card: Doc<"follow_up_cards">, now: number): boolean =>
	shouldEmitReturn({
		cardCreatedAt: card.createdAt,
		cardStatus: card.status,
		minGapMs: minReturnGapForTier(card.tier),
		now,
	});
