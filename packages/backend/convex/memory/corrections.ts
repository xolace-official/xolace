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
	readAt: number;
}

export type Correction = CorrectionHeard;

export const correctionValidator = v.object({
	now: v.string(),
	was: v.string(),
});

export async function proposeCorrections(
	ctx: ActionCtx,
	input: {
		profileId: Id<"emotional_profiles">;
		reader: MemoryReader;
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

export const CORRECTION_WAIT_MS = 3000;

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

const higherLevel = (
	a: SafeguardLevel | undefined,
	b: SafeguardLevel | undefined
): SafeguardLevel | undefined => {
	if (!(a && b)) {
		return a ?? b;
	}
	return levelAbove(b, a) ? b : a;
};

export const correct = internalAction({
	args: { sessionId: v.id("sessions"), words: v.string() },
	handler: async (ctx, { sessionId, words }): Promise<Correction[]> => {
		const session = await ctx.runQuery(
			internal.memory.corrections.correctionSession,
			{ sessionId }
		);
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
