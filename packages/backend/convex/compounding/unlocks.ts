import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	mutation,
} from "../_generated/server";
import { rungsCounting } from "../achievements/catalog";
import { awardLadderRungs } from "../achievements/ladders";
import { requireSessionOwnership } from "../lib/auth";
import { missedPushAt } from "../lib/missedBeat";
import { loadReadings } from "./readings";
import { computeSteadiness } from "./steadiness";

export async function recordUnlock(
	ctx: MutationCtx,
	session: Doc<"sessions">,
	{ readings, timezone, unlocked }: Awaited<ReturnType<typeof loadReadings>>
): Promise<void> {
	const stateAt = (now: number) =>
		new Map(
			computeSteadiness(readings, { now, timezone, unlocked }).domains.map(
				(d) => [d.domain, d.state]
			)
		);
	const before = stateAt(session.createdAt - 1);
	const at = [...stateAt(session.createdAt)].filter(
		([, state]) => state !== "warming"
	);

	const fresh = at
		.filter(([domain]) => !unlocked.some((u) => u.domain === domain))
		.map(([domain]) => ({ at: session.createdAt, domain }));
	if (fresh.length) {
		await ctx.db.patch("emotional_profiles", session.emotionalProfileId, {
			unlockedDomains: [...unlocked, ...fresh],
		});
		await awardLadderRungs(
			ctx,
			session.emotionalProfileId,
			"areas_unlocked",
			unlocked.length + fresh.length,
			Date.now()
		);
	}

	if (session.domainUnlock) {
		return;
	}
	const domains = at
		.filter(([domain]) => (before.get(domain) ?? "warming") === "warming")
		.map(([domain]) => domain);
	if (domains.length === 0) {
		return;
	}

	const first = ![...before.values()].some((state) => state !== "warming");
	await ctx.db.patch("sessions", session._id, {
		domainUnlock: { domains, first },
	});
	const profile = await ctx.db.get(
		"emotional_profiles",
		session.emotionalProfileId
	);
	await ctx.scheduler.runAt(
		missedPushAt(Date.now(), profile?.typicalUsagePattern?.hourOfDay),
		internal.compounding.unlocks.sendMissedPush,
		{ sessionId: session._id }
	);
}

export const dropColdUnlocks = internalMutation({
	args: { profileId: v.id("emotional_profiles") },
	handler: async (ctx, { profileId }) => {
		const profile = await ctx.db.get("emotional_profiles", profileId);
		if (!profile?.unlockedDomains?.length) {
			return null;
		}
		const { readings, unlocked, truncated } = await loadReadings(
			ctx,
			profileId
		);
		if (truncated) {
			return null;
		}
		const kept = unlocked.filter((u) =>
			readings.some((r) => r.domain === u.domain)
		);
		if (kept.length < unlocked.length) {
			await ctx.db.patch("emotional_profiles", profileId, {
				unlockedDomains: kept,
			});
		}
		return null;
	},
	returns: v.null(),
});

export function unlockEarnsBadge(
	unlocked: readonly { at: number }[],
	sessionAt: number
): boolean {
	const before = unlocked.filter((u) => u.at < sessionAt).length;
	const after = unlocked.filter((u) => u.at <= sessionAt).length;
	return rungsCounting("areas_unlocked").some(
		(r) => before < r.target && r.target <= after
	);
}

/** The unlock was seen: the missed-beat push stands down. */
export const markSeen = mutation({
	args: {
		sessionId: v.id("sessions"),
		/** Only if this unlock earned an area badge. Newer clients only; absent: always. */
		whenBadged: v.optional(v.boolean()),
	},
	handler: async (ctx, { sessionId, whenBadged }) => {
		const { session, profile } = await requireSessionOwnership(ctx, sessionId);
		if (
			whenBadged &&
			!unlockEarnsBadge(profile.unlockedDomains ?? [], session.createdAt)
		) {
			return null;
		}
		if (session.domainUnlock && session.domainUnlock.seenAt === undefined) {
			await ctx.db.patch("sessions", sessionId, {
				domainUnlock: { ...session.domainUnlock, seenAt: Date.now() },
			});
		}
		return null;
	},
	returns: v.null(),
});

export const sendMissedPush = internalMutation({
	args: {
		/**
		 * @deprecated The caller-side quiet-window retry count; the outreach
		 * layer defers through the window now (#764). Ignored.
		 */
		// DEPRECATED(remove-after: backend deploys after #764 have drained every
		// re-check scheduled before it): no replacement, nothing reads it.
		quietRetries: v.optional(v.number()),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, { sessionId }) => {
		const session = await ctx.db.get("sessions", sessionId);
		if (!session?.domainUnlock || session.domainUnlock.seenAt !== undefined) {
			return null;
		}

		await ctx.runMutation(internal.outreach.enqueue.enqueue, {
			content: {
				body: "Part of your Insights has come into focus.",
				title: "Something new is ready.",
			},
			dedupeKey: `domain_unlock:${sessionId}`,
			emotionalProfileId: session.emotionalProfileId,
			intent: "domain_unlock",
			moment: { kind: "domain_unlock", sessionId },
			provenance: { triggerReason: "domain_unlock_missed" },
		});
		return null;
	},
	returns: v.null(),
});
