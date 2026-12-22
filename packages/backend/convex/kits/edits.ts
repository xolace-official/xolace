import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { keepsToolLines } from "../memory/correctionPolicy";
import { doNotRecordOf, wordsToBlock } from "../memory/doNotRecord";
import { kitToolOnChain } from "../memory/gate";
import {
	type KitToolWords,
	reviseKitTool,
	sameToolWords,
} from "../memory/items";
import { kitSourceOf } from "../memory/kitTools";
import { itemLaneEntry } from "../memory/tools";
import { KEPT_FOR_COPIES, makersItem } from "./installItems";
import { fitWords } from "./itemWords";
import { kitsEnabled } from "./switch";

/** What they may change on an item beside its name (#1190); a part left out stays. */
export const editedFields = v.object({
	howToTell: v.optional(v.string()),
	steps: v.optional(v.array(v.string())),
	whenToUse: v.optional(v.string()),
});
export type EditedFields = Infer<typeof editedFields>;

const linesOf = ({ howToTell, name, steps, whenToUse }: KitToolWords) => [
	name,
	whenToUse,
	...steps,
	howToTell,
];

/**
 * An item of their installed kit in their own words (#1243), reached through
 * `memory.remember.correct`: a new version of its tool, and `userEditedAt` on
 * its entry, so an update leaves it theirs. The maker's words typed back are the
 * maker's again. `gone` when kits are off or no installed kit holds the tool;
 * only lines they changed are held to what memory can keep, since the maker's
 * are already there.
 */
export async function editKitTool(
	ctx: MutationCtx,
	tool: Doc<"memory_items">,
	{ name, ...fields }: EditedFields & { name: string }
): Promise<"done" | "gone" | "never_learn" | "refused"> {
	const source = kitSourceOf(tool);
	const installId =
		source && ctx.db.normalizeId("kit_installs", source.installId);
	const install = installId
		? await ctx.db.get("kit_installs", installId)
		: null;
	const kit = install && (await ctx.db.get("kits", install.kitId));
	const chain = tool.chainId ?? tool._id;
	const entry = install?.items.find(
		(i) => i.toolId === chain && i.removed !== true
	);
	if (
		!(kitsEnabled() && kit && KEPT_FOR_COPIES.has(kit.shelf) && entry) ||
		install.emotionalProfileId !== tool.emotionalProfileId ||
		!tool.tool
	) {
		return "gone";
	}
	const before = {
		howToTell: tool.tool.howToTell ?? "",
		name: tool.tool.name ?? tool.text,
		steps: tool.tool.steps,
		whenToUse: tool.tool.whenToUse,
	};
	const words = fitWords({
		howToTell: fields.howToTell ?? before.howToTell,
		name,
		steps: fields.steps ?? before.steps,
		whenToUse: fields.whenToUse ?? before.whenToUse,
	});
	if (!words) {
		return "refused";
	}
	const had = new Set(linesOf(before));
	const never = await doNotRecordOf(ctx, tool.emotionalProfileId);
	const kept = keepsToolLines(
		linesOf(words).filter((line) => !had.has(line)),
		never.flatMap(wordsToBlock)
	);
	if (kept !== "kept") {
		return kept;
	}
	if (sameToolWords(tool.tool, words)) {
		return "done";
	}
	await reviseKitTool(ctx, tool, words);
	const makers = await makersItem(ctx, install.kitId, entry);
	const { userEditedAt: _, ...rest } = entry;
	const edited =
		makers && sameToolWords(makers, words)
			? rest
			: { ...rest, userEditedAt: Date.now() };
	await ctx.db.patch("kit_installs", install._id, {
		items: install.items.map((i) => (i === entry ? edited : i)),
	});
	return "done";
}

/**
 * Personal memory was just switched on or off: every kit item in their own words
 * is embedded again, in the words that setting allows (`kitLaneText`).
 */
export async function embedReworded(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<void> {
	const items: ({ id: Id<"memory_items"> } & ReturnType<
		typeof itemLaneEntry
	>)[] = [];
	for await (const install of ctx.db
		.query("kit_installs")
		.withIndex("by_emotionalProfileId_and_kitId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)) {
		for (const entry of install.items) {
			const tool =
				entry.userEditedAt === undefined
					? null
					: await kitToolOnChain(ctx, profileId, entry.toolId);
			if (tool) {
				items.push({ id: tool._id, ...itemLaneEntry(tool) });
			}
		}
	}
	if (items.length > 0) {
		await ctx.scheduler.runAfter(0, internal.memory.items.embedKitTools, {
			items,
			profileId,
		});
	}
}
