import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
} from "../_generated/server";
import { awardAchievement } from "../achievements/award";
import { letterCheckDeps } from "../ai/letters/run";
import { captureLetterEvent } from "./analytics";
import { checkLetterText } from "./decide";
import { letterProfileOf } from "./profiles";
import { RECHECK_DELAYS_MS, textHashOf } from "./rules";
import { holdForReview, raiseLetterRisk, riskArgs } from "./send";

const recheckOutcomeValidator = v.union(
	v.object({ kind: v.literal("pass") }),
	v.object({ kind: v.literal("unavailable") }),
	v.object({ kind: v.literal("returned") }),
	v.object({ kind: v.literal("held"), textHash: v.string() }),
	v.object({
		kind: v.literal("risk"),
		level: riskArgs.level,
		peak: riskArgs.peak,
	})
);

export const unchecked = internalQuery({
	args: { letterId: v.id("letters") },
	handler: async (ctx, args) => {
		const letter = await ctx.db.get("letters", args.letterId);
		return letter?.status === "unchecked" ? { text: letter.text } : null;
	},
	returns: v.union(v.null(), v.object({ text: v.string() })),
});

export const recheck = internalAction({
	args: { letterId: v.id("letters") },
	handler: async (ctx, args) => {
		const letter = await ctx.runQuery(internal.letters.check.unchecked, args);
		if (!letter) {
			return null;
		}
		const check = await checkLetterText(letter.text, letterCheckDeps);
		let outcome: typeof recheckOutcomeValidator.type;
		switch (check.kind) {
			case "risk":
				outcome = {
					kind: "risk",
					level: check.level,
					...(check.peak && { peak: check.peak }),
				};
				break;
			case "held":
				outcome = { kind: "held", textHash: await textHashOf(letter.text) };
				break;
			case "lang":
			case "fixable":
				outcome = { kind: "returned" };
				break;
			case "unavailable":
				outcome = { kind: "unavailable" };
				break;
			default:
				outcome = { kind: "pass" };
		}
		await ctx.runMutation(internal.letters.check.apply, {
			letterId: args.letterId,
			outcome,
		});
		return null;
	},
	returns: v.null(),
});

async function flagLateRisk(
	ctx: MutationCtx,
	sender: Id<"emotional_profiles">,
	level: "elevated" | "crisis"
): Promise<void> {
	const row = await letterProfileOf(ctx, sender);
	if (row && row.lateRisk !== "crisis") {
		await ctx.db.patch("letter_profiles", row._id, { lateRisk: level });
	}
}

export const apply = internalMutation({
	args: { letterId: v.id("letters"), outcome: recheckOutcomeValidator },
	handler: async (ctx, { letterId, outcome }) => {
		const letter = await ctx.db.get("letters", letterId);
		if (letter?.status !== "unchecked") {
			return null;
		}
		const now = Date.now();
		const recheckCount = (letter.recheckCount ?? 0) + 1;
		const sender = letter.senderProfileId;
		switch (outcome.kind) {
			case "pass":
				await ctx.db.patch("letters", letterId, {
					checkedAt: now,
					recheckCount,
					status: "waiting",
				});
				if (sender) {
					await awardAchievement(ctx, sender, "first-letter", now);
				}
				await ctx.scheduler.runAfter(0, internal.letters.match.place, {
					letterId,
				});
				break;
			case "risk":
				if (sender) {
					await raiseLetterRisk(ctx, {
						level: outcome.level,
						profileId: sender,
						...(outcome.peak && { peak: outcome.peak }),
					});
					await flagLateRisk(ctx, sender, outcome.level);
				}
				await ctx.db.delete("letters", letterId);
				break;
			case "held": {
				const heldBefore = sender
					? await ctx.db
							.query("letters")
							.withIndex("by_sender_hash", (q) =>
								q.eq("senderProfileId", sender).eq("textHash", outcome.textHash)
							)
							.first()
					: null;
				if (heldBefore?.status === "held") {
					await ctx.db.delete("letters", letterId);
					break;
				}
				await ctx.db.patch("letters", letterId, {
					heldLate: true,
					recheckCount,
					status: "held",
					textHash: outcome.textHash,
				});
				if (sender) {
					await holdForReview(ctx, letterId, sender, now);
				}
				break;
			}
			case "returned":
				await ctx.db.patch("letters", letterId, {
					recheckCount,
					status: "returned",
				});
				if (sender) {
					await captureLetterEvent(ctx, sender, {
						event: "letter_returned",
						properties: { why: "recheck" },
					});
				}
				break;
			default: {
				const next = RECHECK_DELAYS_MS[recheckCount];
				await ctx.db.patch("letters", letterId, {
					recheckCount,
					recheckDueAt: now + (next ?? 0),
				});
				if (next !== undefined) {
					await ctx.scheduler.runAfter(next, internal.letters.check.recheck, {
						letterId,
					});
				}
			}
		}
		return null;
	},
	returns: v.null(),
});
