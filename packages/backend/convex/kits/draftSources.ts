import type { Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { KIT_LIMITS } from "../lib/shared";
import { SPECIALTIES } from "../lib/specialties";
import { entriesMatching, queryWords } from "../library/search";
import { memoryAccess, type ToolForKit, toolsForKit } from "../memory/gate";
import { contentAvailable } from "./content";
import {
	entryKeptFromAi,
	installOf,
	KEPT_FOR_COPIES,
	sayableItem,
	versionNumbered,
} from "./installItems";
import { itemTakenDown, keptFromAi, linkOnlyTo, mayRemix } from "./links";
import { itemsShown } from "./page";
import type { draftToolValidator, KitItem } from "./validators";

/**
 * What a draft works from (#1191), one builder per way into the maker: their
 * own tools, the kit they're remixing, or, from scratch, their tools beside what
 * Xolace has that could fit. `make.draftInput` reads one, `ai/kits.ts` drafts it.
 */

export type DraftTool = Infer<typeof draftToolValidator>;

/** More tools than a kit holds, so the maker has some to swap in. */
const TOOLS_OFFERED = 12;
/** More than the exercise bank will ever hold. */
const EXERCISES_READ = 200;
/** Lantern reads Xolace picks from, the closest to the kit's line and needs. */
const READS_OFFERED = 20;

export async function activeExercises(ctx: QueryCtx) {
	const bank = await ctx.db.query("exercises").take(EXERCISES_READ);
	return bank.filter((exercise) => exercise.active);
}

/** A piece of theirs, ready to play: the only piece a kit of theirs can hold. */
export async function ownReadyPiece(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	key: string
): Promise<boolean> {
	const id = ctx.db.normalizeId("pieces", key);
	const piece = id ? await ctx.db.get("pieces", id) : null;
	return piece?.state === "ready" && piece.emotionalProfileId === profileId;
}

export async function theirTools(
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

/** What a tool opens as a kit item; a piece only while it's theirs and ready. */
async function opensAs(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	{ tool: { opens } }: ToolForKit
): Promise<Pick<DraftTool, "contentKey" | "kind">> {
	if (opens?.kind === "vent" || opens?.kind === "reflection") {
		return { kind: opens.kind };
	}
	const theirs =
		opens?.kind !== "piece" ||
		(await ownReadyPiece(ctx, profileId, opens.key ?? ""));
	return opens?.key && theirs
		? { contentKey: opens.key, kind: opens.kind }
		: { kind: "plain" };
}

/**
 * Their own tools as kit items, the ones that keep helping first; at least
 * `atLeast` of them are picked. `total` counts every tool they have.
 */
export async function ownTools(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	{ atLeast, now }: { atLeast: number; now: number }
): Promise<{ tools: DraftTool[]; total: number }> {
	const all = await theirTools(ctx, profileId, now);
	const offered = all.slice(0, TOOLS_OFFERED);
	const helping = offered.filter((tool) => tool.helps).length;
	const picked = Math.min(Math.max(helping, atLeast), KIT_LIMITS.itemsMax);
	const tools: DraftTool[] = [];
	for (const [at, tool] of offered.entries()) {
		tools.push({
			...itemWordsOf(tool),
			...(await opensAs(ctx, profileId, tool)),
			key: tool.id,
			picked: at < picked,
			toolId: tool.id,
		});
	}
	return { tools, total: all.length };
}

/** "let_it_land" as a name: an exercise's title is its key. */
export const exerciseName = (title: string) =>
	fits(title.replaceAll("_", " "), KIT_LIMITS.itemFieldMaxChars);

/** Something of Xolace's a kit from scratch can hold, and what it is, in a line. */
export interface XolaceItem {
	about: string;
	item: DraftTool;
}

/**
 * What Xolace has that a kit could hold: its exercises, the reads closest to
 * what the kit is for, and a Xolacer by specialty. Nothing of the person's.
 */
export async function xolaceItems(
	ctx: QueryCtx,
	forWhen: string,
	needs: readonly { label: string }[]
): Promise<XolaceItem[]> {
	const unpicked = { howToTell: "", picked: false, steps: [], whenToUse: "" };
	const exercises = (await activeExercises(ctx)).map((exercise) => ({
		about: `an exercise, ${Math.ceil(exercise.estimatedMinutes)} min${
			exercise.targetEmotions.length > 0
				? `, for feeling ${exercise.targetEmotions.join(", ")}`
				: ""
		}`,
		item: {
			...unpicked,
			contentKey: exercise.title,
			key: `exercise:${exercise.title}`,
			kind: "exercise" as const,
			name: exerciseName(exercise.title),
		},
	}));
	const asked = queryWords([...needs.map((n) => n.label), forWhen].join(" "));
	const found = asked
		? await entriesMatching(ctx, asked).take(READS_OFFERED)
		: [];
	const reads = found.map((read) => ({
		about: `a short read: ${read.dek}`,
		item: {
			...unpicked,
			contentKey: read.slug,
			key: `read:${read.slug}`,
			kind: "read" as const,
			name: read.title.slice(0, KIT_LIMITS.itemFieldMaxChars),
		},
	}));
	const people = SPECIALTIES.map((specialty) => ({
		about: `a person on Xolace who listens to ${specialty.listensTo}`,
		item: {
			...unpicked,
			contentKey: specialty.slug,
			key: `xolacer:${specialty.slug}`,
			kind: "xolacer" as const,
			name: `Talk to someone about ${specialty.label.toLowerCase()}`,
		},
	}));
	return [...exercises, ...reads, ...people];
}

/**
 * The kit they're remixing: their installed kit, while it's still theirs to
 * use. Null when they don't have it, it was taken down, or what they have was
 * delisted (`mayRemix`). The draft and the save both check here.
 */
export async function remixedKit(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	kitId: string | undefined
): Promise<{
	install: Doc<"kit_installs">;
	kit: Doc<"kits">;
	version: Doc<"kit_versions">;
} | null> {
	const id = kitId === undefined ? null : ctx.db.normalizeId("kits", kitId);
	const kit = id ? await ctx.db.get("kits", id) : null;
	const install = kit && (await installOf(ctx, profileId, kit._id));
	if (!(install && KEPT_FOR_COPIES.has(kit.shelf))) {
		return null;
	}
	const version = await ctx.db.get("kit_versions", install.versionId);
	return version && mayRemix(kit, version) ? { install, kit, version } : null;
}

/** One item of the original as the remix starts with it; null when it can't. */
async function remixedItem(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	item: KitItem
): Promise<Omit<DraftTool, "picked"> | null> {
	const { howToTell, itemKey, name, steps, whenToUse } = item;
	const words = { howToTell, key: itemKey, name, steps, whenToUse };
	if (item.kind === "plain") {
		return {
			...words,
			...(item.action ? { action: item.action } : {}),
			kind: "plain",
		};
	}
	if (!("contentKey" in item)) {
		return { ...words, kind: item.kind };
	}
	if (
		item.kind === "piece" &&
		!(await ownReadyPiece(ctx, profileId, item.contentKey))
	) {
		return null;
	}
	return (await contentAvailable(ctx, item))
		? { ...words, contentKey: item.contentKey, kind: item.kind }
		: { ...words, kind: "plain" };
}

/**
 * The original's items as a remix starts with them, in its order: the ones they
 * removed from their kit are there, not picked, and so is what's past a kit's
 * limit, since a copy keeps what its maker dropped (#1243). Left behind: one that was
 * taken down (#1248), the original
 * maker's notes ("why it helped me" is theirs to say) and their piece, which
 * only they can put in a kit. An item whose content is gone stays as a plain
 * item. One its maker dropped since a version that was delisted stays behind, as
 * that whole version would (`mayRemix`). With personal memory off, an item they
 * reworded starts in its maker's words (`sayableItem`).
 *
 * `unchecked` keys the items whose words Xolace never checked for them
 * (`entryKeptFromAi`, as Talk asks): a link-only kit's, a version never
 * reviewed, or one that was delisted (#1247). The draft keeps those away from the model, since a stranger's
 * words never steer someone else's session (#1189).
 */
export async function remixedItems(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	original: {
		install: Doc<"kit_installs">;
		kit: Doc<"kits">;
		version: Doc<"kit_versions">;
	}
): Promise<{ tools: DraftTool[]; unchecked: string[] }> {
	const { install, kit, version } = original;
	const removed = new Set(
		install.items.filter((entry) => entry.removed).map((e) => e.itemKey)
	);
	const tools: DraftTool[] = [];
	const unchecked: string[] = [];
	let room: number = KIT_LIMITS.itemsMax;
	for (const item of await itemsShown(ctx, version, install, sayableItem)) {
		if (itemTakenDown(kit, item.itemKey)) {
			continue;
		}
		const entry = install.items.find((e) => e.itemKey === item.itemKey);
		// A removed one is shown in the words of the version they have.
		const from =
			entry && !entry.removed && entry.version !== version.number
				? await versionNumbered(ctx, kit._id, entry.version)
				: null;
		const started =
			from && !mayRemix(kit, from)
				? null
				: await remixedItem(ctx, profileId, item);
		if (!started) {
			continue;
		}
		const picked = !removed.has(item.itemKey) && room > 0;
		tools.push({ ...started, picked });
		room -= picked ? 1 : 0;
		const kept = entry
			? await entryKeptFromAi(ctx, original, entry)
			: linkOnlyTo(kit, version, profileId) ||
				keptFromAi(kit, version, profileId);
		if (kept) {
			unchecked.push(item.itemKey);
		}
	}
	return { tools, unchecked };
}
