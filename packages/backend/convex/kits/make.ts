import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalQuery,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../_generated/server";
import { awardAchievement } from "../achievements/award";
import { requireAuth } from "../lib/auth";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { KIT_COVER_KEYS, KIT_LIMITS, KIT_TIMER_MINUTES } from "../lib/shared";
import {
	memoryAccess,
	ownToolChain,
	type ToolForKit,
	toolsForKit,
} from "../memory/gate";
import { captureKit } from "./analytics";
import { contentAvailable } from "./content";
import { installVersion } from "./install";
import { closed, unavailable } from "./installItems";
import { lighterToday } from "./lighterToday";
import { kitsEnabled } from "./switch";
import {
	clientNeedValidator,
	draftToolValidator,
	type KitItem,
	type MadeItem,
	madeItemValidator,
} from "./validators";

/**
 * Making a support kit (#1191, #1238). `ai/kits.ts` drafts one from their own
 * tools and stores nothing; `save` is what commits it: the kit, its first
 * version and the maker's own installed kit, through the same install path as
 * any kit they add. An item drafted from a tool of the maker's own stays that
 * tool, with its history; only what they wrote fresh becomes a kit tool.
 */

/** More tools than a kit holds, so the maker has some to swap in. */
const TOOLS_OFFERED = 12;
/** Tools the offer names before "and three more". */
const TOOLS_NAMED = 2;
/** More than the curated list of needs will ever hold. */
const NEEDS_READ = 200;

const invalid = { code: "invalid" as const, ok: false as const };

/** The needs a kit can be about, in the team's order. */
async function activeNeeds(ctx: QueryCtx) {
	const needs = await ctx.db.query("kit_needs").take(NEEDS_READ);
	return needs
		.filter((need) => need.active)
		.sort((a, b) => a.order - b.order)
		.map(({ label, slug }) => ({ label, slug }));
}

async function theirTools(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	now: number
): Promise<ToolForKit[]> {
	const access = await memoryAccess(ctx, profileId, "rememberScreen");
	return await toolsForKit(ctx, access, now);
}

/** The words as a kit item holds them: from a capital, cut at its limit. */
function fits(text: string, max: number): string {
	const words = text.trim();
	return (words.charAt(0).toUpperCase() + words.slice(1)).slice(0, max).trim();
}

/** Tools are named to the person they help ("your walk"); an item stands alone. */
const NAMED_TO_THEM = /^(?:your|the) /i;

function itemWordsOf({ name, tool }: ToolForKit) {
	const field = KIT_LIMITS.itemFieldMaxChars;
	return {
		howToTell: fits(tool.howToTell ?? "", field),
		name: fits(name.replace(NAMED_TO_THEM, ""), field),
		steps: tool.steps
			.map((step) => fits(step, KIT_LIMITS.stepMaxChars))
			.filter((step) => step !== "")
			.slice(0, KIT_LIMITS.stepsMax),
		whenToUse: fits(tool.whenToUse, field),
	};
}

/**
 * "Make them a kit" (#1191): offered once at least a kit's worth of their own
 * tools keep helping, and only until they've made one. Null hides it: kits
 * switched off, personal memory off, too few such tools, a kit made, or no
 * needs to pick from, which a kit can't be saved without.
 */
export const offer = query({
	args: { now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return null;
		}
		const made = await ctx.db
			.query("kits")
			.withIndex("by_maker", (q) => q.eq("makerUserId", profile._id))
			.first();
		if (made || (await activeNeeds(ctx)).length === 0) {
			return null;
		}
		const tools = await theirTools(ctx, profile._id, clientNow(args.now));
		const helping = tools.filter((tool) => tool.helps);
		if (helping.length < KIT_LIMITS.itemsMin) {
			return null;
		}
		return {
			more: helping.length - TOOLS_NAMED,
			names: helping.slice(0, TOOLS_NAMED).map((tool) => tool.name),
		};
	},
	returns: v.union(
		v.null(),
		v.object({ more: v.number(), names: v.array(v.string()) })
	),
});

/** The needs the maker picks 1–3 of. */
export const needs = query({
	args: {},
	handler: async (ctx) => {
		await requireAuth(ctx);
		return kitsEnabled() ? await activeNeeds(ctx) : [];
	},
	returns: v.array(clientNeedValidator),
});

/** More than the exercise bank will ever hold. */
const EXERCISES_READ = 200;

/** The exercises a maker can add, each by the title a kit item points at. */
export const exercises = query({
	args: {},
	handler: async (ctx) => {
		await requireAuth(ctx);
		if (!kitsEnabled()) {
			return [];
		}
		const bank = await ctx.db.query("exercises").take(EXERCISES_READ);
		return bank
			.filter((exercise) => exercise.active)
			.map(({ estimatedMinutes, title }) => ({
				minutes: estimatedMinutes,
				title,
			}));
	},
	returns: v.array(v.object({ minutes: v.number(), title: v.string() })),
});

/** What a tool opens as a kit item; a piece joins with #1239, plain until then. */
function opensAs({ tool: { opens } }: ToolForKit) {
	if (!opens || opens.kind === "piece") {
		return { kind: "plain" as const };
	}
	if (opens.kind === "vent" || opens.kind === "reflection") {
		return { kind: opens.kind };
	}
	return opens.key
		? { contentKey: opens.key, kind: opens.kind }
		: { kind: "plain" as const };
}

/** What `ai.kits.draft` works from: their tools as kit items, and the needs. */
export const draftInput = internalQuery({
	args: { now: v.number() },
	handler: async (ctx, { now }) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return closed;
		}
		const all = await theirTools(ctx, profile._id, clientNow(now));
		if (all.length < KIT_LIMITS.itemsMin) {
			return { code: "too_few" as const, ok: false as const };
		}
		const tools = all.slice(0, TOOLS_OFFERED);
		const helping = tools.filter((tool) => tool.helps).length;
		const picked = Math.min(
			Math.max(helping, KIT_LIMITS.itemsMin),
			KIT_LIMITS.itemsMax
		);
		return {
			needs: await activeNeeds(ctx),
			ok: true as const,
			profileId: profile._id,
			tools: tools.map((tool, at) => ({
				...itemWordsOf(tool),
				...opensAs(tool),
				key: tool.id as string,
				picked: at < picked,
				toolId: tool.id,
			})),
		};
	},
	returns: v.union(
		v.object({
			needs: v.array(clientNeedValidator),
			ok: v.literal(true),
			profileId: v.id("emotional_profiles"),
			tools: v.array(draftToolValidator),
		}),
		v.object({
			code: v.union(v.literal("closed"), v.literal("too_few")),
			ok: v.literal(false),
		})
	),
});

const fitsLimit = (text: string, max: number, min = 1) =>
	text.length >= min && text.length <= max;

/** The item as it's kept: trimmed, empty steps gone; null past a limit (#1183). */
function keptItem(item: MadeItem): KitItem | null {
	const field = KIT_LIMITS.itemFieldMaxChars;
	const steps = item.steps.map((s) => s.trim()).filter((s) => s !== "");
	const note = item.note?.trim();
	const words = {
		howToTell: item.howToTell.trim(),
		name: item.name.trim(),
		steps,
		whenToUse: item.whenToUse.trim(),
	};
	const wordsFit =
		fitsLimit(words.name, field) &&
		fitsLimit(words.whenToUse, field) &&
		fitsLimit(words.howToTell, field, 0) &&
		fitsLimit(note ?? "", KIT_LIMITS.noteMaxChars, 0) &&
		steps.length <= KIT_LIMITS.stepsMax &&
		steps.every((step) => fitsLimit(step, KIT_LIMITS.stepMaxChars));
	if (!(wordsFit && actionFits(item))) {
		return null;
	}
	const { note: _, toolId: __, ...rest } = item;
	return {
		...rest,
		...words,
		...(note ? { note } : {}),
		itemKey: crypto.randomUUID(),
	};
}

function actionFits(item: MadeItem): boolean {
	const action = item.kind === "plain" ? item.action : undefined;
	if (action?.kind === "timer") {
		return (
			Number.isInteger(action.minutes) &&
			action.minutes >= KIT_TIMER_MINUTES.min &&
			action.minutes <= KIT_TIMER_MINUTES.max
		);
	}
	return (
		action === undefined ||
		fitsLimit(action.slot.trim(), KIT_LIMITS.itemFieldMaxChars)
	);
}

/**
 * The items that stand for a tool of the maker's own, by item key, each tool
 * once. The app says which tool an item came from; only one they still hold
 * counts, and an item without one becomes a kit tool.
 */
async function ownToolsOf(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	items: { itemKey: string; toolId?: Id<"memory_items"> }[],
	now: number
): Promise<Map<string, Id<"memory_items">>> {
	const access = await memoryAccess(ctx, profileId, "rememberScreen");
	const own = new Map<string, Id<"memory_items">>();
	const taken = new Set<Id<"memory_items">>();
	for (const { itemKey, toolId } of items) {
		const chain = toolId && (await ownToolChain(ctx, access, toolId, now));
		if (chain && !taken.has(chain)) {
			taken.add(chain);
			own.set(itemKey, chain);
		}
	}
	return own;
}

async function needsFit(ctx: QueryCtx, slugs: string[]): Promise<boolean> {
	if (
		slugs.length < KIT_LIMITS.needsMin ||
		slugs.length > KIT_LIMITS.needsMax ||
		new Set(slugs).size !== slugs.length
	) {
		return false;
	}
	const known = new Set((await activeNeeds(ctx)).map((need) => need.slug));
	return slugs.every((slug) => known.has(slug));
}

/** A Xolacer's kit says so, like the rest of what they make here. */
async function makerTypeOf(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<Doc<"kits">["makerType"]> {
	const xolacer = await ctx.db
		.query("xolacer_profiles")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.first();
	return xolacer?.active && xolacer.complete ? "xolacer" : "user";
}

const saveResult = v.union(
	v.object({
		installId: v.id("kit_installs"),
		kitId: v.id("kits"),
		/** "Someone else might need this" may show: today's check-in was lighter. */
		offerShare: v.boolean(),
		ok: v.literal(true),
	}),
	v.object({
		/**
		 * `closed`: kits are off. `invalid`: past a limit the app also holds.
		 * `unavailable`: content an item opens is gone.
		 */
		code: v.union(
			v.literal("closed"),
			v.literal("invalid"),
			v.literal("unavailable")
		),
		ok: v.literal(false),
	})
);

/**
 * Save a made kit: private to its maker until they share it (#1240), so it has
 * no credit yet and reads as a draft. `prompted` says Xolace offered it.
 */
export const save = mutation({
	args: {
		coverKey: v.string(),
		forWhen: v.string(),
		from: v.literal("tools"),
		items: v.array(madeItemValidator),
		name: v.string(),
		needs: v.array(v.string()),
		prompted: v.boolean(),
		/** Their midnight, by the phone's clock: which check-ins are today's. */
		todayStartsAt: v.number(),
	},
	handler: async (ctx, args): Promise<Infer<typeof saveResult>> => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return closed;
		}
		const name = args.name.trim();
		const forWhen = args.forWhen.trim();
		const items = args.items.map(keptItem).filter((item) => item !== null);
		if (
			!(
				fitsLimit(name, KIT_LIMITS.nameMaxChars) &&
				fitsLimit(forWhen, KIT_LIMITS.forWhenMaxChars) &&
				KIT_COVER_KEYS.some((key) => key === args.coverKey) &&
				items.length === args.items.length &&
				items.length >= KIT_LIMITS.itemsMin &&
				items.length <= KIT_LIMITS.itemsMax &&
				(await needsFit(ctx, args.needs))
			)
		) {
			return invalid;
		}
		for (const item of items) {
			if (!(await contentAvailable(ctx, item))) {
				return unavailable;
			}
		}
		const now = Date.now();
		const kitId = await ctx.db.insert("kits", {
			coverKey: args.coverKey,
			createdAt: now,
			makerType: await makerTypeOf(ctx, profile._id),
			makerUserId: profile._id,
			needs: args.needs,
			shelf: "none",
		});
		const version = { items, number: 1 };
		const versionId = await ctx.db.insert("kit_versions", {
			...version,
			coverKey: args.coverKey,
			createdAt: now,
			forWhen,
			kitId,
			language: "en",
			name,
			needs: args.needs,
		});
		await ctx.db.patch("kits", kitId, { liveVersionId: versionId });
		const { installId } = await installVersion(ctx, profile._id, {
			kit: { _id: kitId },
			now,
			own: await ownToolsOf(
				ctx,
				profile._id,
				// Every item was kept, or the save was refused above.
				items.map(({ itemKey }, at) => ({
					itemKey,
					toolId: args.items[at]?.toolId,
				})),
				now
			),
			version: { ...version, _id: versionId },
		});
		await awardAchievement(ctx, profile._id, "first-kit-made", now);
		await captureKit(ctx, "kit_made", profile._id, {
			from: "own_tools",
			prompted: args.prompted,
		});
		return {
			installId,
			kitId,
			offerShare: await lighterToday(ctx, profile._id, {
				now,
				todayStartsAt: args.todayStartsAt,
			}),
			ok: true,
		};
	},
	returns: saveResult,
});
