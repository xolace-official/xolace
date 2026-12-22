import type Anthropic from "@anthropic-ai/sdk";
import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import { action } from "../_generated/server";
import { plainActionValidator, wordingFlagValidator } from "../kits/validators";
import { within } from "../lib/deadline";
import { rateLimiter } from "../lib/rateLimits";
import { KIT_COVER_KEYS } from "../lib/shared";
import { recordAnthropicCall } from "../memory/costLedger";
import { buildKitDraftPrompt, parseKitDraft } from "./kitDraft";
import {
	CLASSIFIER_MODEL,
	extractTextFromResponse,
	getAnthropicClient,
	thinkingOff,
} from "./providers/anthropic";

const KIT_DRAFT_MODEL = CLASSIFIER_MODEL;
const KIT_DRAFT_MAX_TOKENS = 2500;
const DRAFT_DEADLINE_MS = 20_000;

/** Xolace's wording for an item, whole fields, for the maker to take or leave. */
const suggestionValidator = v.object({
	action: v.optional(plainActionValidator),
	flags: v.array(wordingFlagValidator),
	howToTell: v.optional(v.string()),
	name: v.optional(v.string()),
	steps: v.optional(v.array(v.string())),
	whenToUse: v.optional(v.string()),
});

const draftItemValidator = v.object({
	contentKey: v.optional(v.string()),
	draftedBy: v.union(v.literal("xolace"), v.literal("maker")),
	howToTell: v.string(),
	/** Unique in the draft; nothing the app sends back. */
	key: v.string(),
	kind: v.union(
		v.literal("exercise"),
		v.literal("track"),
		v.literal("read"),
		v.literal("xolacer"),
		v.literal("vent"),
		v.literal("reflection"),
		v.literal("plain")
	),
	name: v.string(),
	/** In the kit as drafted; the rest are offered beside them. */
	picked: v.boolean(),
	steps: v.array(v.string()),
	suggestion: v.optional(suggestionValidator),
	whenToUse: v.string(),
});

const draftResult = v.union(
	v.object({
		draft: v.object({
			coverKey: v.string(),
			forWhen: v.string(),
			items: v.array(draftItemValidator),
			name: v.string(),
			needs: v.array(v.string()),
		}),
		ok: v.literal(true),
		/** False when Xolace's words didn't come: nothing named, nothing checked. */
		wordsChecked: v.boolean(),
	}),
	v.object({
		/** `closed`: kits are off. `too_few`: fewer tools than a kit holds. */
		code: v.union(v.literal("closed"), v.literal("too_few")),
		ok: v.literal(false),
	})
);

async function askForDraft(prompt: {
	system: string;
	user: string;
}): Promise<Anthropic.Message | null> {
	const abort = new AbortController();
	const call = getAnthropicClient()
		.messages.create(
			{
				max_tokens: KIT_DRAFT_MAX_TOKENS,
				messages: [{ content: prompt.user, role: "user" }],
				model: KIT_DRAFT_MODEL,
				system: prompt.system,
				thinking: thinkingOff(KIT_DRAFT_MODEL),
			},
			{ maxRetries: 1, signal: abort.signal }
		)
		.catch((error: unknown) => {
			if (!abort.signal.aborted) {
				console.error("[kits] draft failed", error);
			}
			return null;
		});
	return await within(call, DRAFT_DEADLINE_MS, () => null, abort);
}

/**
 * Drafts a support kit from their own tools (#1191): the kit's name, "for
 * when…" line, needs and cover, and wording Xolace would change before someone
 * else reads it, each a suggestion beside their words. Stores nothing.
 *
 * A tool that opens a vent or a reflection never goes to the model (#1189):
 * it comes back as it is. Past the daily limit, or when the model doesn't
 * answer, the draft still comes with their tools in it (`wordsChecked: false`).
 * Drafting from scratch and from a remix widen `from` with #1239.
 */
export const draft = action({
	args: { from: v.literal("tools"), now: v.optional(v.number()) },
	handler: async (ctx, { now }): Promise<Infer<typeof draftResult>> => {
		const startedAt = Date.now();
		const input = await ctx.runQuery(internal.kits.make.draftInput, {
			now: now ?? startedAt,
		});
		if (!input.ok) {
			return input;
		}
		const { needs, profileId, tools } = input;
		const sent = tools.filter(
			(tool) => !(tool.kind === "vent" || tool.kind === "reflection")
		);
		const { ok: allowed } = await rateLimiter.limit(ctx, "kitDraft", {
			key: profileId,
		});
		const response =
			allowed && sent.length > 0
				? await askForDraft(buildKitDraftPrompt({ needs, tools: sent }))
				: null;
		if (response) {
			await recordAnthropicCall(ctx, {
				feature: "kit_draft",
				model: KIT_DRAFT_MODEL,
				profileId,
				response,
				startedAt,
			});
		}
		const reply = response
			? parseKitDraft(extractTextFromResponse(response), { needs, tools: sent })
			: null;
		return {
			draft: {
				coverKey: reply?.coverKey ?? KIT_COVER_KEYS[0],
				forWhen: reply?.forWhen ?? "",
				items: tools.map((tool) => {
					const said = reply?.suggestions.get(sent.indexOf(tool));
					if (!said) {
						return { ...tool, draftedBy: "maker" as const };
					}
					const { slot, ...words } = said;
					// Only a plain item can hold a slot: content keeps what it opens.
					const slotAction =
						slot && tool.kind === "plain"
							? { action: { kind: "reach_out" as const, slot } }
							: {};
					return {
						...tool,
						draftedBy: "maker" as const,
						suggestion: { ...words, ...slotAction },
					};
				}),
				name: reply?.name ?? "",
				needs: reply?.needs ?? [],
			},
			ok: true,
			wordsChecked: reply !== null,
		};
	},
	returns: draftResult,
});
