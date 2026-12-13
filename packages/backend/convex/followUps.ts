import {
	vResultValidator,
	vWorkflowId,
	type WorkflowId,
	WorkflowManager,
} from "@convex-dev/workflow";
import { paginationOptsValidator } from "convex/server";
import { type Infer, v } from "convex/values";
import { components, internal } from "./_generated/api";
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
	ACUTE_NUDGE_BODY,
	buildFollowUpCardPrompt,
	fallbackFollowUpCard,
} from "./ai/prompts/followUpCardWriter";
import {
	compoundingFor,
	type StretchRef,
	spendStretch,
} from "./compounding/stretches";
import { deleteResponsesForCard } from "./followUpResponses";
import { anchorAnswerValidator, cardTextOf } from "./followUps/anchors";
import { anchorVersion } from "./followUps/eventVersion";
import { cardTextIsPublic } from "./followUps/publicSurface";
import { resolveCardCore, userResponseValidator } from "./followUps/resolve";
import { queueRewrite } from "./followUps/rewrite";
import { requireAuth } from "./lib/auth";
import {
	followUpCadence,
	followUpTier,
	minReturnGapForTier,
	shouldEmitReturn,
	shouldReshowShownCard,
	shouldSupersede,
	WAITING_CARD_LIFETIME_MS,
} from "./lib/followUpCadence";
import { hasPremium } from "./lib/premium";
import { domainOf } from "./lib/understandingVocab";
import {
	domainValidator,
	type safeguardLevelValidator,
} from "./lib/validators";
import { extractionOf } from "./memory/readMarks";
import { collapseCard } from "./outreach/telegram/checkIn";
import { nudgeFirstLine } from "./outreach/telegram/copy";
import schema from "./schema";

const MAX_CARD_CHARS = 200;

export const workflow = new WorkflowManager(components.workflow);

// Active = a card whose lifecycle is still owned by a live workflow.
// Exported for lib/sessionCascade, which purges cards per-session.
export const ACTIVE_STATUSES = new Set<Doc<"follow_up_cards">["status"]>([
	"pending",
	"ready",
	"shown",
]);

/**
 * Cancel a card's workflow, tolerating an already-terminal one.
 * Shared with lib/sessionCascade so both purge paths swallow identically.
 */
export async function cancelFollowUpWorkflow(
	ctx: MutationCtx,
	workflowId: WorkflowId
): Promise<void> {
	try {
		await workflow.cancel(ctx, workflowId);
	} catch {
		// Already terminal — nothing to cancel.
	}
}

// =============================================================
// The durable follow-up workflow
// =============================================================
//
// Sleep durations are passed as args (never in-body constants) so cadence
// tuning never reshapes the function — deterministic journal replay.
//
// NOTE: this is a strictly sequential sleep chain — do NOT reintroduce a
// `Promise.race([awaitEvent, sleep])` here. @convex-dev/workflow refuses to
// replay the handler while ANY journal step is in progress, so racing a
// long-lived `awaitEvent` against a `sleep` deadlocks the workflow the moment
// the sleep fires (the still-pending event step blocks every future poll).
// The "user returned" path is handled in `markReturn`, which flips the card to
// `ready` and cancels this workflow directly — no event needed.
export const followUpWorkflow = workflow
	.define({
		args: {
			emotionalProfileId: v.id("emotional_profiles"),
			expiryMs: v.number(),
			sessionId: v.id("sessions"),
			stage1Ms: v.number(),
			stage2Ms: v.number(),
		},
	})
	.handler(async (step, args): Promise<void> => {
		const workflowId = step.workflowId;

		// Stage 1: wait, then nudge if the user hasn't returned (card still pending).
		await step.sleep(args.stage1Ms, { name: "stage1" });
		await step.runMutation(internal.followUps.sendFollowUpNudge, {
			workflowId,
		});

		// Stage 2: wait again, nudge again if still pending.
		await step.sleep(args.stage2Ms, { name: "stage2" });
		await step.runMutation(internal.followUps.sendFollowUpNudge, {
			workflowId,
		});

		// Expiry: no return after both nudges → retire the card.
		await step.sleep(args.expiryMs, { name: "expiry" });
		await step.runMutation(internal.followUps.markCardExpired, { workflowId });
	});

// =============================================================
// Workflow start (called from a node action that wrote cardText)
// =============================================================

/**
 * Pre-flight context for the card writer + start gate. Returns null when the
 * session should NOT spawn a follow-up (already has one, or doesn't qualify) —
 * saving a wasted Haiku call. The authoritative idempotency + supersede check
 * is re-done atomically in `createAndStart`.
 */
type StartContextSignals = {
	safeguardLevel: Infer<typeof safeguardLevelValidator> | null;
	intensity: number | null;
	primaryEmotion: string | null;
	granularLabel: string | null;
	confirmationState: string | null;
};

const stretchRefValidator = v.object({
	domain: domainValidator,
	stretchStartedAt: v.number(),
});

/**
 * The stretch a completed session's follow-up checks in on (#522, #492 §3–4):
 * a domain tonight's session touched that is compounding (never easing) and
 * hasn't had its check-in; top-ranked wins. Nothing on an abandoned, burned,
 * or elevated/crisis session, so the trigger stays unused for the next
 * ordinary one. Xolace+ only. The safeguard gate lives here, not in
 * compounding/, which never reads safeguard state.
 */
async function compoundingFollowUp(
	ctx: QueryCtx,
	session: Doc<"sessions">,
	metadata: Doc<"emotional_metadata"> | null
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
	// Entitlement outage reads as free: compounding timing is Xolace+, and an
	// ordinary follow-up must not fail with it.
	if (!(profile && (await hasPremium(ctx, profile).catch(() => false)))) {
		return null;
	}
	const touched = new Set(metadata.thematicTags.map(domainOf));
	const top = (await compoundingFor(ctx, profile._id)).find(
		(c) => c.state === "compounding" && !c.followUpUsed && touched.has(c.domain)
	);
	return top ? { domain: top.domain, stretchStartedAt: top.startedAt } : null;
}

type StartContext = {
	emotionalProfileId: Id<"emotional_profiles">;
	escalationDerived: boolean;
	signals: StartContextSignals;
	compounding: StretchRef | null;
	/** Compounding alone earned this one: standard tier (#522). */
	compoundingOnly: boolean;
	cardCtx: {
		mirrorText: string | null;
		followUpReason: string | null;
		primaryEmotion: string | null;
		granularLabel: string | null;
		gaveUp: boolean;
	};
};

export const getStartContext = internalQuery({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args): Promise<StartContext | null> => {
		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session) {
			return null;
		}
		if (session.followUpWorkflowId) {
			return null; // already started (idempotent)
		}

		const metadata: Doc<"emotional_metadata"> | null = await ctx.runQuery(
			internal.understanding.getUnderstanding,
			{ sessionId: args.sessionId }
		);
		// A trigger, not a tier bump: compounding can earn a session its follow-up
		// on its own, and rides along on one the session earned anyway.
		const compounding = await compoundingFollowUp(ctx, session, metadata);
		if (session.requiresFollowUp !== true && !compounding) {
			return null;
		}

		const gaveUp = session.confirmationState === "gave_up";
		const escalationDerived = session.escalationTriggered === true;

		// Concrete (non-optional) shape — every field present (null when absent) so
		// it matches the createAndStart `signals` validator exactly.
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
				// gave_up sessions have no landed mirror — write mirror-free.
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

/**
 * Generate the check-in card text (Haiku) and start the durable workflow.
 * Scheduled off the critical path when a session completes (or an escalation
 * session is abandoned). The card row + workflow ALWAYS start — even on a Haiku
 * outage (FALLBACK_FOLLOWUP_CARD) — so safety-relevant follow-ups are never
 * silently dropped. The Anthropic SDK is fetch-based, so this needs no node.
 */
export const startFollowUpWorkflow = internalAction({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args) => {
		const start = await ctx.runQuery(internal.followUps.getStartContext, {
			sessionId: args.sessionId,
		});
		if (!start) {
			return; // already started, or session no longer qualifies
		}

		const tier = start.compoundingOnly
			? "standard"
			: followUpTier(start.signals);

		// Memory enrichment: suppressed for acute tier — a crisis check-in stays
		// presence-first and wound-light, never "you keep feeling this way".
		const semanticProfile =
			tier === "acute"
				? null
				: (
						await ctx.runQuery(internal.memory.gate.readForTurn, {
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

/**
 * Atomically: re-check idempotency + weight-aware supersede, start the
 * workflow, create the card row, and pin the workflowId on the session.
 */
export const createAndStart = internalMutation({
	args: {
		cardText: v.string(),
		// The stretch the card names (#522); absent on an ordinary follow-up.
		compounding: v.optional(stretchRefValidator),
		emotionalProfileId: v.id("emotional_profiles"),
		escalationDerived: v.boolean(),
		sessionId: v.id("sessions"),
		// Pass the pure signals so cadence/tier is computed from one source here.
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
		// Idempotency: session may already have a workflow (double completion).
		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session || session.followUpWorkflowId) {
			return null;
		}

		// Earned by compounding alone: always standard, whatever the signals say.
		const compoundingOnly = session.requiresFollowUp !== true;
		if (compoundingOnly && !args.compounding) {
			return null;
		}
		const cadence = followUpCadence(compoundingOnly ? {} : args.signals);
		const newTier = cadence.tier;

		// One-active-per-profile + weight-aware supersede.
		const active = await getActiveCardForProfile(ctx, args.emotionalProfileId);
		if (active && !shouldSupersede(newTier, active.tier)) {
			// Lower-weight session — skip entirely (do not start). A compounding
			// stretch stays unspent for the next session.
			return null;
		}
		// Spent only now the workflow is certain to start. A sibling session in
		// the same stretch may have spent it since getStartContext looked.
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
		// An ordinary follow-up that lost the stretch to a sibling keeps going,
		// but without the framing: naming the domain again would be a re-fire.
		const cardText =
			args.compounding && !spent
				? fallbackFollowUpCard(newTier)
				: args.cardText;
		if (active) {
			// Equal-or-higher weight — cancel the old workflow and mark superseded.
			await workflow.cancel(ctx, active.workflowId);
			await ctx.db.patch("follow_up_cards", active._id, {
				status: "superseded",
			});
			await collapseCard(ctx, active._id);
		}

		const workflowId = await workflow.start(
			ctx,
			internal.followUps.followUpWorkflow,
			{
				emotionalProfileId: args.emotionalProfileId,
				expiryMs: cadence.expiryMs,
				sessionId: args.sessionId,
				stage1Ms: cadence.stage1Ms,
				stage2Ms: cadence.stage2Ms,
			},
			{ context: {}, onComplete: internal.followUps.onFollowUpComplete }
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
			// The close recorded "none"; compounding is what started this one.
			...(compoundingOnly ? { followUpDecidedBy: "compounding" as const } : {}),
		});
		// Memory read the session before the writer finished: its rewrite
		// (#1104) comes now, since extraction's came before there was a card.
		if (await extractionOf(ctx, args.sessionId)) {
			await queueRewrite(ctx, args.sessionId);
		}
		return null;
	},
});

// =============================================================
// Workflow-driven card transitions (all idempotent on status === "pending")
// =============================================================

export const markCardExpired = internalMutation({
	args: { workflowId: vWorkflowId },
	handler: async (ctx, args) => {
		const card = await getCardByWorkflow(ctx, args.workflowId);
		// A ready card is NEVER downgraded to expired by the timer.
		if (!card || card.status !== "pending") {
			return null;
		}
		await ctx.db.patch("follow_up_cards", card._id, { status: "expired" });
		await collapseCard(ctx, card._id);
		return null;
	},
});

/** A card's workflow nudges twice; this bounds the count read. */
const MAX_NUDGES_PER_CARD = 10;

/**
 * Nudge a still-pending card through the outreach layer, which decides whether
 * and where (#764): the toggle, quiet window, escalation hold and channel are
 * all its gates. Acute tier sends a recency-anchored, wound-free body; other
 * cards send their text only when `cardTextIsPublic` allows (ADR 0005), else
 * the tier's generic line.
 *
 * Args unchanged, so sleeping workflows keep calling it. The nudge number in
 * the dedupe key comes from the card's earlier nudges, not an arg.
 */
export const sendFollowUpNudge = internalMutation({
	args: { workflowId: vWorkflowId },
	handler: async (ctx, args) => {
		const card = await getCardByWorkflow(ctx, args.workflowId);
		if (!card || card.status !== "pending") {
			return null;
		}

		// The lock screen isn't private (ADR 0005): an acute, escalation-derived
		// or domain-naming card's text stays in-app. An anchored event's after
		// version once its day is over, as the app asks then (#1107).
		let body = cardTextOf(card, await anchorVersion(ctx, card, Date.now()));
		if (card.tier === "acute") {
			body = ACUTE_NUDGE_BODY;
		} else if (!cardTextIsPublic(card)) {
			body = fallbackFollowUpCard(card.tier);
		}

		const earlier = await ctx.db
			.query("outreach")
			.withIndex("by_follow_up", (q) => q.eq("followUpId", card._id))
			.take(MAX_NUDGES_PER_CARD);
		await ctx.runMutation(internal.outreach.enqueue.enqueue, {
			content: { body },
			dedupeKey: `nudge:${card._id}:${earlier.length + 1}`,
			emotionalProfileId: card.emotionalProfileId,
			followUpId: card._id,
			intent: "nudge",
			provenance: { triggerReason: `follow_up_${card.tier}` },
			tier: card.tier,
			// Telegram's history outlives the lock screen: never the card text.
			variants: { telegram: { body: nudgeFirstLine(card.tier) } },
		});
		return null;
	},
});

/** Component onComplete hook — purge the workflow's journal tables. */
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

// =============================================================
// Return detection (client → app open)
// =============================================================

/**
 * Called on app open when a pending follow-up exists. Flips the card to `ready`
 * (so the check-in sheet surfaces) and cancels the cadence workflow, guarded so
 * it only fires after the gap (never in the same sitting) and only for a
 * still-pending card. The guard lives here, not in the client, for robustness.
 */
export const markReturn = mutation({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const card = await getActiveCardForProfile(ctx, profile._id);
		if (!card) {
			return null;
		}

		// shouldEmitReturn already requires status === "pending" + gap elapsed.
		if (
			shouldEmitReturn({
				cardCreatedAt: card.createdAt,
				cardStatus: card.status,
				minGapMs: minReturnGapForTier(card.tier),
				now: Date.now(),
			})
		) {
			await ctx.db.patch("follow_up_cards", card._id, {
				readyAt: Date.now(),
				status: "ready",
			});
			// Stop the nudge/expiry cadence — the user is back.
			try {
				await workflow.cancel(ctx, card.workflowId);
			} catch {
				// Already terminal — nothing to cancel.
			}
		}
		return null;
	},
	returns: v.null(),
});

// =============================================================
// Client read + write surface (the check-in sheet + profile section)
// =============================================================

/**
 * The card to surface on reopen, if any. A `ready` card (fresh return / nudge)
 * always surfaces. An unresolved `shown` card — one the user saw but never
 * answered, e.g. backgrounded the app mid-check-in — only re-surfaces once its
 * re-show cooldown has elapsed, so it doesn't nag on every launch. Gating here
 * (server) keeps the client render pure — it never has to read the clock.
 *
 * @deprecated Shipped builds' v1 check-in only. The app reads
 * `followUps/waiting.getWaitingCard` since S4 (`DEPRECATIONS.md`).
 */
export const getReadyCard = query({
	args: {},
	handler: async (ctx) => {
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
			shouldReshowShownCard({ now: Date.now(), shownAt: shown.shownAt })
		) {
			return shown;
		}
		return null;
	},
});

/**
 * Stamp a card as shown when the sheet mounts. Flips `ready → shown` on the
 * first surface, and re-stamps `shownAt` when an unresolved `shown` card
 * re-surfaces after its cooldown (client-gated) — so the next re-show cooldown
 * is measured from the latest viewing. Any terminal status is left untouched.
 *
 * The first showing also stamps `firstShownAt` (never re-stamped) and
 * schedules the silent 3-day expiry (`followUps/waiting`). A card shown before
 * that stamp existed starts its 3 days on its next showing.
 */
export const markShown = mutation({
	args: { cardId: v.id("follow_up_cards") },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const card = await ctx.db.get("follow_up_cards", args.cardId);
		if (!card || card.emotionalProfileId !== profile._id) {
			return null;
		}
		if (card.status !== "ready" && card.status !== "shown") {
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
		return null;
	},
	returns: v.null(),
});

/**
 * Resolve a card with the user's response (an answer or a dismiss). Builds
 * since #1103 also send the anchor's answer they tapped (`anchorAnswer`);
 * old builds send the response alone, which still works.
 */
export const resolveCard = mutation({
	args: {
		anchorAnswer: v.optional(anchorAnswerValidator),
		cardId: v.id("follow_up_cards"),
		response: userResponseValidator,
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		// Any unanswered card the user owns, superseded ones included; a second
		// answer is a no-op. The outcome stays server-side: this returns null.
		await resolveCardCore(ctx, {
			anchorAnswer: args.anchorAnswer,
			cardId: args.cardId,
			profileId: profile._id,
			response: args.response,
			source: "app",
		});
		return null;
	},
	returns: v.null(),
});

/** Profile Follow-Ups section — full history, newest first. */
// Profile teaser default. The full history will live on a dedicated
// "See all check-ins" screen (TODO) which can pass a larger limit.
const PROFILE_FOLLOWUP_LIMIT = 5;
// Hard ceiling so a client-supplied limit can never request unbounded rows.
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
		// Clamp the client-provided limit: floor to an int, bound to [1, MAX],
		// and fall back to the default for missing/NaN/Infinity values.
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

// Profile Follow-ups tab: the slim row both queries below return.
const cardFields = schema.tables.follow_up_cards.validator.fields;
const profileCardValidator = v.object({
	_id: v.id("follow_up_cards"),
	cardText: cardFields.cardText,
	createdAt: cardFields.createdAt,
	escalationDerived: cardFields.escalationDerived,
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
		createdAt: card.createdAt,
		escalationDerived: card.escalationDerived,
		status: card.status,
		tier: card.tier,
		userResponse: card.userResponse,
	};
}

// Cards per open status on the tab's pinned groups. A profile holds at most a
// handful open at once (one live workflow, supersedes resolve on dismiss).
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
 * time. The client skips open statuses here; `profileOpenCards` pins those.
 * Successor to `listForProfile`, which shipped builds still call.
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

// =============================================================
// Privacy cleanup (called by dataWipe + accountDeletion)
// =============================================================

/**
 * Cancel any active workflow and purge all follow-up cards for a profile.
 * Idempotent; safe to call repeatedly. Returns the number of cards purged.
 */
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
			if (ACTIVE_STATUSES.has(card.status)) {
				// Cancel the live workflow so it stops nudging a deleted user.
				await cancelFollowUpWorkflow(ctx, card.workflowId);
			}
			// Its Telegram check-in goes neutral, buttons gone, before the card.
			await collapseCard(ctx, card._id);
			await deleteResponsesForCard(ctx, card._id);
			await ctx.db.delete("follow_up_cards", card._id);
		}

		// A profile accrues one card per session, so it can hold more than a
		// single transaction can drain. Reschedule while we filled a batch and
		// stop once the tail comes back short, so deletion clears every card.
		if (cards.length === PURGE_BATCH_SIZE) {
			await ctx.scheduler.runAfter(0, internal.followUps.purgeForProfile, {
				emotionalProfileId: args.emotionalProfileId,
			});
		}

		return cards.length;
	},
});

// =============================================================
// Internal helpers (shared lookups)
// =============================================================

async function getCardByWorkflow(
	ctx: QueryCtx,
	workflowId: Doc<"follow_up_cards">["workflowId"]
): Promise<Doc<"follow_up_cards"> | null> {
	return await ctx.db
		.query("follow_up_cards")
		.withIndex("by_workflow", (q) => q.eq("workflowId", workflowId))
		.unique();
}

/** The single active (pending|ready|shown) card for a profile, if any. */
async function getActiveCardForProfile(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<Doc<"follow_up_cards"> | null> {
	for (const status of ["pending", "ready", "shown"] as const) {
		const card = await ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_status", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId).eq("status", status)
			)
			.order("desc")
			.first();
		if (card) {
			return card;
		}
	}
	return null;
}
