import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	type ActionCtx,
	internalAction,
	internalQuery,
} from "../_generated/server";
import {
	MEMORY_CORRECTIONS_MODEL,
	requestCorrections,
} from "../ai/memoryCorrections";
import {
	buildCorrectionPrompt,
	type CorrectionHeard,
	parseCorrectionReply,
} from "../ai/prompts/memoryCorrections";
import { extractTextFromResponse } from "../ai/providers/anthropic";
import {
	keepsWordsPrivate,
	levelAbove,
	type SafeguardLevel,
} from "../ai/safeguard";
import { within } from "../lib/deadline";
import { safeguardLevelValidator } from "../lib/validators";
import { admitCorrection, soundsLikeCorrection } from "./correctionPolicy";
import { recordAnthropicCall } from "./costLedger";
import type { MemoryReader } from "./gate";
import type { MemoryItemType } from "./itemValidators";

// =============================================================
// CORRECTING MEMORY BY TALKING (#1082, spec #1073): "it was my brother, not
// my dad", said in a vent or a Talk, corrects the memory item it names. No
// card, no form: the reply takes it in with one quiet line.
//
// Two steps, so the mirror can read for corrections beside its classifier
// and keep them once it knows the session's safety level:
// 1. `proposeCorrections`: one quick model call over their words and the
//    items the gate lets this reader see (none with memory off).
// 2. `keepCorrections`: the correction policy, then a new version of each
//    item (`memory/items.ts` `applyCorrections`). Readers see only it.
// Neither ever fails the reply: a failed read is no correction.
//
// A vent is read only when the user has correctable items, and a free
// user's only when the words sound like a correction (`CORRECTION_CUES`,
// tier read by `hasPremium` in `correctionInput`); a Say more's added words
// are read the same way (ai/clarify.ts), and a crisis mirror never waits on
// the read. A Talk makes no correction call: its preload tells the companion
// to take one in with a quiet line, and extraction keeps it when the Talk
// ends (`corrects` in ai/prompts/memoryItems.ts, applied by `saveItems`).
// What may be corrected is memory/correctionPolicy.ts (never a feeling).
//
// A correction overrides the old claim in every reader through the gate:
// `openMemory` puts the facts they set right after the memory profile, a
// recalled episode that taught the old claim carries `corrected`, and the
// profile writer reads them. Purging the session that holds a chain's newest
// version gives the version before it back.
// =============================================================

/** What a user's words were read to correct, before the policy. */
export interface CorrectionProposal {
	corrections: {
		item: {
			id: Id<"memory_items">;
			importance: number;
			text: string;
			type: MemoryItemType;
		};
		text: string;
		quote: string;
	}[];
	doNotRecord: string[];
	generation: number;
	/** When the items were read: a wipe after it leaves nothing to keep. */
	readAt: number;
}

/** One kept correction: what Xolace had, and what it keeps now. */
export type Correction = CorrectionHeard;

export const correctionValidator = v.object({
	now: v.string(),
	was: v.string(),
});

/**
 * Read a user's words for corrections of what this reader may see. Null when
 * there is nothing to correct, memory is off, or the read failed.
 */
export async function proposeCorrections(
	ctx: ActionCtx,
	input: {
		profileId: Id<"emotional_profiles">;
		reader: MemoryReader;
		/** Stops the model call: an aborted read is no correction. */
		signal?: AbortSignal;
		words: string;
	}
): Promise<CorrectionProposal | null> {
	if (!input.words.trim()) {
		return null;
	}
	try {
		const readAt = Date.now();
		const known = await ctx.runQuery(internal.memory.items.correctionInput, {
			now: readAt,
			profileId: input.profileId,
			reader: input.reader,
		});
		// A free user's words are read only when they sound like a correction:
		// no cue, no call and nothing in the ledger. Plus's always are.
		if (!(known && (known.plus || soundsLikeCorrection(input.words)))) {
			return null;
		}
		const refs = known.items.map((_, i) => `i${i + 1}`);
		const prompt = buildCorrectionPrompt({
			items: known.items.map((item, i) => ({
				ref: refs[i] ?? "",
				text: item.text,
				type: item.type,
			})),
			words: input.words,
		});
		// Read before the call: the ledger keeps a call after a wipe by it.
		const startedAt = Date.now();
		const response = await requestCorrections(prompt, input.signal);
		await recordAnthropicCall(ctx, {
			feature: "memory_corrections",
			model: MEMORY_CORRECTIONS_MODEL,
			profileId: input.profileId,
			response,
			startedAt,
		});
		const corrections = parseCorrectionReply(
			extractTextFromResponse(response),
			refs
		).flatMap((c) => {
			const item = known.items[refs.indexOf(c.ref)];
			return item ? [{ item, quote: c.quote, text: c.text }] : [];
		});
		return {
			corrections,
			doNotRecord: known.doNotRecord,
			generation: known.generation,
			readAt,
		};
	} catch (error) {
		console.error("[memoryCorrections] reading for corrections failed", {
			message: error instanceof Error ? error.message : String(error),
		});
		return null;
	}
}

/**
 * How long a mirror waits on the correction read once it is ready to keep
 * it. The read runs beside the classifier, so it has usually answered by
 * then; a slow or rate-limited one must not hold the mirror for the client's
 * own timeout and retries.
 */
export const CORRECTION_WAIT_MS = 3000;

/**
 * Start reading a mirror's words for corrections, beside its other work.
 * Call what it returns when the mirror is ready to keep them: the proposal,
 * or null if the read is still out {@link CORRECTION_WAIT_MS} later, when it
 * is stopped. A late read is no correction.
 */
export function startCorrectionRead(
	ctx: ActionCtx,
	input: {
		profileId: Id<"emotional_profiles">;
		reader: MemoryReader;
		words: string;
	}
): () => Promise<CorrectionProposal | null> {
	const abort = new AbortController();
	const read = proposeCorrections(ctx, { ...input, signal: abort.signal });
	return () => within(read, CORRECTION_WAIT_MS, () => null, abort);
}

/**
 * Keep what the correction policy admits of a proposal, as new versions of
 * the items it names, resting on this session. Nothing from a crisis
 * session, and only people from an elevated Talk, as for any item.
 */
export async function keepCorrections(
	ctx: ActionCtx,
	proposal: CorrectionProposal | null,
	session: {
		profileId: Id<"emotional_profiles">;
		sessionId: Id<"sessions">;
		entryType: string | undefined;
		safeguardLevel: SafeguardLevel | undefined;
		words: string;
	}
): Promise<Correction[]> {
	if (!proposal || proposal.corrections.length === 0) {
		return [];
	}
	const source = {
		crisis: session.safeguardLevel === "crisis",
		peopleOnly: keepsWordsPrivate(session.entryType, session.safeguardLevel),
		text: session.words,
	};
	const admitted = proposal.corrections.flatMap((c) => {
		const kept = admitCorrection(c, source, proposal.doNotRecord);
		return kept ? [{ id: c.item.id, quote: kept.quote, text: c.text }] : [];
	});
	if (admitted.length === 0) {
		return [];
	}
	try {
		const changed = await ctx.runMutation(
			internal.memory.items.applyCorrections,
			{
				corrections: admitted,
				generation: proposal.generation,
				profileId: session.profileId,
				readAt: proposal.readAt,
				sessionId: session.sessionId,
			}
		);
		return changed.map(({ was, now }) => ({ now, was }));
	} catch (error) {
		console.error("[memoryCorrections] keeping a correction failed", {
			message: error instanceof Error ? error.message : String(error),
		});
		return [];
	}
}

/** What a session tells the correction policy, read in one transaction. */
export const correctionSession = internalQuery({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, { sessionId }) => {
		const session = await ctx.db.get("sessions", sessionId);
		if (!session) {
			return null;
		}
		return {
			entryType: session.entryType,
			profileId: session.emotionalProfileId,
			safeguardLevel: higherLevel(
				session.safeguardLevel,
				session.talkSafety?.level
			),
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			entryType: v.optional(v.string()),
			profileId: v.id("emotional_profiles"),
			safeguardLevel: v.optional(safeguardLevelValidator),
		})
	),
});

/** The higher of two safety levels: a Talk's live peak can pass its verdict. */
const higherLevel = (
	a: SafeguardLevel | undefined,
	b: SafeguardLevel | undefined
): SafeguardLevel | undefined => {
	if (!(a && b)) {
		return a ?? b;
	}
	return levelAbove(b, a) ? b : a;
};

/**
 * Correct memory from what a user said in one session: read their words for
 * corrections and keep what the policy admits. The memory module's correct
 * by talking, whole; the mirror runs its two steps apart. Never rejects.
 */
export const correct = internalAction({
	args: { sessionId: v.id("sessions"), words: v.string() },
	handler: async (ctx, { sessionId, words }): Promise<Correction[]> => {
		const session = await ctx.runQuery(
			internal.memory.corrections.correctionSession,
			{ sessionId }
		);
		// A crisis session teaches memory nothing, and one whose words stay
		// private (an elevated Talk) has no quote to rest a correction on:
		// neither is read.
		if (
			!session ||
			keepsWordsPrivate(session.entryType, session.safeguardLevel)
		) {
			return [];
		}
		const proposal = await proposeCorrections(ctx, {
			profileId: session.profileId,
			reader: session.entryType === "talk" ? "talk" : "mirror",
			words,
		});
		return await keepCorrections(ctx, proposal, {
			...session,
			sessionId,
			words,
		});
	},
	returns: v.array(correctionValidator),
});
