import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { type Domain, domainOf } from "../lib/understandingVocab";
import { judgeOpen, opens, sharedSessions, shareTrend } from "./detect";
import { loadReadings } from "./readings";
import { computeSteadiness } from "./steadiness";
import { recordUnlock } from "./unlocks";

const RETURNING_MS = 30 * 86_400_000;
const LINK_MIN_SESSIONS = 2;

export interface Compounding {
	band: number;
	baseline: number;
	coDomains: { domain: Domain; firstBelowAt: number }[];
	domain: Domain;
	followUpUsed: boolean;
	gap: number;
	returning: boolean;
	shareTrend: number;
	startedAt: number;
	state: "compounding" | "easing";
	stretchId: string;
	upsellShown: boolean;
}

const newestStretches = (
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	domain: Domain
) =>
	ctx.db
		.query("compounding_stretches")
		.withIndex("by_emotionalProfileId_and_domain_and_startedAt", (q) =>
			q.eq("emotionalProfileId", profileId).eq("domain", domain)
		)
		.order("desc")
		.take(2);

export async function evaluateCompounding(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	{ sessionId }: { sessionId?: Id<"sessions"> } = {}
): Promise<void> {
	const now = Date.now();
	const opening = new Set<Domain>();
	if (sessionId) {
		const meta = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
			.unique();
		for (const tag of meta?.thematicTags ?? []) {
			const domain = domainOf(tag);
			if (domain) {
				opening.add(domain);
			}
		}
	}

	const loaded = await loadReadings(ctx, profileId);
	const { readings, timezone, unlocked } = loaded;
	const clock = { now, timezone, unlocked };
	const session = sessionId && (await ctx.db.get("sessions", sessionId));
	if (session) {
		await recordUnlock(ctx, session, loaded);
	}
	for (const d of computeSteadiness(readings, clock).domains) {
		const [newest] = await newestStretches(ctx, profileId, d.domain);
		if (newest && newest.endedAt === undefined) {
			const judged = judgeOpen(d, newest, clock);
			if (!("ended" in judged)) {
				continue;
			}
			await ctx.db.patch("compounding_stretches", newest._id, {
				endedAt: judged.endedAt,
			});
			if (judged.ended === "usual") {
				continue;
			}
		}
		if (opening.has(d.domain) && opens(d, clock)) {
			await ctx.db.insert("compounding_stretches", {
				anchorBaseline: d.raw.baseline,
				domain: d.domain,
				emotionalProfileId: profileId,
				startedAt: now,
			});
		}
	}
}

export const evaluate = internalMutation({
	args: {
		profileId: v.id("emotional_profiles"),
		sessionId: v.optional(v.id("sessions")),
		startFollowUp: v.optional(v.boolean()),
	},
	handler: async (ctx, { profileId, sessionId, startFollowUp }) => {
		await evaluateCompounding(ctx, profileId, { sessionId });
		if (startFollowUp && sessionId) {
			await ctx.scheduler.runAfter(
				0,
				internal.followUps.startFollowUpWorkflow,
				{ sessionId }
			);
		}
		return null;
	},
	returns: v.null(),
});

export async function compoundingFor(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	{
		now,
		loaded,
	}: { now: number; loaded?: Awaited<ReturnType<typeof loadReadings>> }
): Promise<Compounding[]> {
	const { readings, timezone, unlocked } =
		loaded ?? (await loadReadings(ctx, profileId));
	const live: Omit<Compounding, "coDomains">[] = [];
	for (const d of computeSteadiness(readings, { now, timezone, unlocked })
		.domains) {
		const [row, previous] = await newestStretches(ctx, profileId, d.domain);
		if (!row || row.endedAt !== undefined) {
			continue;
		}
		const judged = judgeOpen(d, row, { now, timezone });
		if ("ended" in judged) {
			continue;
		}
		live.push({
			...judged,
			domain: d.domain,
			followUpUsed: row.followUpStartedAt !== undefined,
			returning:
				previous?.endedAt !== undefined &&
				row.startedAt - previous.endedAt <= RETURNING_MS,
			shareTrend: shareTrend(readings, d.domain, now),
			startedAt: row.startedAt,
			stretchId: `${d.domain}:${row.startedAt}`,
			upsellShown: row.upsellShownAt !== undefined,
		});
	}

	return live
		.sort((a, b) => b.gap - a.gap || b.shareTrend - a.shareTrend)
		.map((c) => ({
			...c,
			coDomains: live
				.filter(
					(o) =>
						o.domain !== c.domain &&
						sharedSessions(readings, c.domain, o.domain, now) >=
							LINK_MIN_SESSIONS
				)
				.map((o) => ({ domain: o.domain, firstBelowAt: o.startedAt }))
				.sort((a, b) => a.firstBelowAt - b.firstBelowAt),
		}));
}

export interface StretchRef {
	domain: Domain;
	stretchStartedAt: number;
}

export async function spendStretch(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	{ domain, stretchStartedAt }: StretchRef,
	event: "followUpStartedAt" | "upsellShownAt"
): Promise<boolean> {
	const row = await ctx.db
		.query("compounding_stretches")
		.withIndex("by_emotionalProfileId_and_domain_and_startedAt", (q) =>
			q
				.eq("emotionalProfileId", profileId)
				.eq("domain", domain)
				.eq("startedAt", stretchStartedAt)
		)
		.unique();
	if (!row || row[event] !== undefined) {
		return false;
	}
	await ctx.db.patch("compounding_stretches", row._id, { [event]: Date.now() });
	return true;
}
