import type Anthropic from "@anthropic-ai/sdk";
import type { FunctionReturnType } from "convex/server";
import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import { action } from "../_generated/server";
import { readsAsCrisis } from "../kits/care";
import {
	draftToolValidator,
	madeFromValidator,
	plainActionValidator,
	wordingFlagValidator,
} from "../kits/validators";
import { within } from "../lib/deadline";
import { rateLimiter } from "../lib/rateLimits";
import { KIT_COVER_KEYS, KIT_LIMITS } from "../lib/shared";
import { recordAnthropicCall } from "../memory/costLedger";
import {
	buildKitDraftPrompt,
	type KitDraftReply,
	parseKitDraft,
	type ScratchAsk,
	type WordingSuggestion,
} from "./kitDraft";
import {
	CLASSIFIER_MODEL,
	extractTextFromResponse,
	getAnthropicClient,
	thinkingOff,
} from "./providers/anthropic";

const KIT_DRAFT_MODEL = CLASSIFIER_MODEL;
const KIT_DRAFT_MAX_TOKENS = 2500;
const DRAFT_DEADLINE_MS = 20_000;

/**
 * What Xolace flags in an item's words, and its wording for them, whole
 * fields, to take or leave. A flag can come with no wording at all.
 */
const suggestionValidator = v.object({
	action: v.optional(plainActionValidator),
	flags: v.array(wordingFlagValidator),
	howToTell: v.optional(v.string()),
	name: v.optional(v.string()),
	/** Their words it flagged ("Kofi"); empty when it didn't say which. */
	says: v.array(v.string()),
	steps: v.optional(v.array(v.string())),
	whenToUse: v.optional(v.string()),
});

const draftItemValidator = v.object({
	...draftToolValidator.fields,
	draftedBy: v.union(v.literal("xolace"), v.literal("maker")),
	suggestion: v.optional(suggestionValidator),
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
		/**
		 * `closed`: kits are off, or the kit to remix isn't theirs any more.
		 * `too_few`: from tools, fewer than a kit holds.
		 * `crisis`: from scratch, their line reads as one; the app opens the care
		 * sheet over it, and nothing was drafted.
		 */
		code: v.union(
			v.literal("closed"),
			v.literal("too_few"),
			v.literal("crisis")
		),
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

type DraftInput = Extract<
	FunctionReturnType<typeof internal.kits.make.draftInput>,
	{ ok: true }
>;
type DraftItem = Infer<typeof draftItemValidator>;

/** One of their items (or the original's) with what Xolace said about its words. */
function withSuggestion(
	tool: Infer<typeof draftToolValidator>,
	said: WordingSuggestion | undefined
): DraftItem {
	if (!said) {
		return { ...tool, draftedBy: "maker" };
	}
	const { slot, ...words } = said;
	// Only a plain item can hold a slot, and only where it does nothing yet:
	// content keeps what it opens, and a timer its minutes.
	const slotAction =
		slot && tool.kind === "plain" && tool.action?.kind !== "timer"
			? { action: { kind: "reach_out" as const, slot } }
			: {};
	return {
		...tool,
		draftedBy: "maker",
		suggestion: { ...words, ...slotAction },
	};
}

/**
 * The items as drafted. From scratch, Xolace's picks decide what's in: their
 * tools stay listed either way, and of Xolace's own things only the picked
 * ones come back, in their words, for when the maker said the kit is for.
 */
function draftedItems(
	{ tools, xolaces }: DraftInput,
	sent: DraftInput["tools"],
	reply: KitDraftReply | null,
	scratch: ScratchAsk | undefined
): DraftItem[] {
	const items = tools.map((tool) => {
		const at = sent.indexOf(tool);
		const item = withSuggestion(tool, reply?.suggestions.get(at));
		return scratch && reply ? { ...item, picked: reply.picks.has(at) } : item;
	});
	if (!(scratch && reply)) {
		return items;
	}
	const picked = xolaces.flatMap(({ item }, at) => {
		const pick = reply.picks.get(sent.length + at);
		return pick
			? [
					{
						...item,
						draftedBy: "xolace" as const,
						picked: true,
						whenToUse: pick.whenToUse ?? scratch.forWhen,
					},
				]
			: [];
	});
	return [...items, ...picked];
}

/**
 * Drafts a support kit (#1191), one action for every way into the maker. It
 * names the kit and offers wording Xolace would change before someone else
 * reads it, each a suggestion beside their words. Stores nothing.
 *
 * - `tools`: from their own tools, with the "for when…" line, needs and cover.
 * - `scratch`: from `forWhen` and `needs`, which come back as they are. Xolace
 *   picks what fits from their tools and its own exercises, reads and Xolacers.
 * - `remix`: from the items of `remixOfKitId`, a kit they have; its line, needs
 *   and cover come along.
 *
 * An item that opens a vent or a reflection is left out of the draft's prompt,
 * whoever wrote it, and comes back as it is. What #1189 rules out is its words
 * steering someone else's session as a prompt, not reading them: the check
 * before a link goes out reads every item (`./kitWording.ts`). Past the daily limit, or when the
 * model doesn't answer, the draft still comes with its items
 * (`wordsChecked: false`); from scratch, those are the tools that keep helping.
 */
export const draft = action({
	args: {
		/** From scratch: when it's for, and the needs they picked. */
		forWhen: v.optional(v.string()),
		from: madeFromValidator,
		needs: v.optional(v.array(v.string())),
		now: v.optional(v.number()),
		remixOfKitId: v.optional(v.string()),
	},
	handler: async (ctx, args): Promise<Infer<typeof draftResult>> => {
		const startedAt = Date.now();
		const forWhen = (args.forWhen ?? "")
			.trim()
			.slice(0, KIT_LIMITS.forWhenMaxChars);
		const input = await ctx.runQuery(internal.kits.make.draftInput, {
			forWhen,
			from: args.from,
			needs: args.needs ?? [],
			now: args.now ?? startedAt,
			remixOfKitId: args.remixOfKitId,
		});
		if (!input.ok) {
			return input;
		}
		if (args.from === "scratch" && (await readsAsCrisis(ctx, forWhen))) {
			return { code: "crisis", ok: false };
		}
		const { kit, needs, profileId, tools, xolaces } = input;
		const sent = tools.filter(
			(tool) => !(tool.kind === "vent" || tool.kind === "reflection")
		);
		const theirs = needs.filter((need) => args.needs?.includes(need.slug));
		const scratch =
			args.from === "scratch"
				? {
						forWhen,
						needs: theirs.map((need) => need.label),
						xolaces: xolaces.map(({ about, item }) => ({
							about,
							name: item.name,
						})),
					}
				: undefined;
		const ask = { needs, scratch, tools: sent };
		// Only a draft that asks the model counts towards the day's limit.
		const allowed =
			sent.length + xolaces.length > 0 &&
			(await rateLimiter.limit(ctx, "kitDraft", { key: profileId })).ok;
		const response = allowed
			? await askForDraft(buildKitDraftPrompt(ask))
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
			? parseKitDraft(extractTextFromResponse(response), ask)
			: null;
		const kept = scratch
			? { forWhen, needs: theirs.map((need) => need.slug) }
			: kit;
		return {
			draft: {
				coverKey: kit?.coverKey ?? reply?.coverKey ?? KIT_COVER_KEYS[0],
				forWhen: kept?.forWhen ?? reply?.forWhen ?? "",
				items: draftedItems(input, sent, reply, scratch),
				name: reply?.name || (kit?.name ?? ""),
				needs: kept?.needs ?? reply?.needs ?? [],
			},
			ok: true,
			wordsChecked: reply !== null,
		};
	},
	returns: draftResult,
});
