import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { copyOfTool, sayableItemName, shownTool } from "./installItems";

/**
 * What the check-in after a kit offer asks (#1251, words from #1220). The card
 * keeps only `TRIED_SOMETHING`; the name is read from the tool each time, so it
 * goes with the item.
 */

export const TRIED_SOMETHING = "You tried something new. Did it help?";
const tried = (name: string) => `You tried ${name}. Did it help?`;

/** On their own screen. Unnamed once the model may not read the item (delisted): Talk reads this too. */
export async function triedQuestion(
	ctx: QueryCtx,
	tool: Doc<"memory_items">
): Promise<string> {
	const shown = await shownTool(ctx, tool);
	const name = tool.tool?.name;
	return shown && !shown.keptFromAi && name ? tried(name) : TRIED_SOMETHING;
}

/** On a push, a lock screen or Telegram: named only when the name gives nothing away (`sayableItemName`). */
export async function triedInPublic(
	ctx: QueryCtx,
	tool: Doc<"memory_items">
): Promise<string> {
	const shown = await shownTool(ctx, tool);
	const copy = await copyOfTool(ctx, tool);
	const kit = copy && (await ctx.db.get("kits", copy.install.kitId));
	if (!(kit && shown?.kit && tool.tool?.name) || shown.keptFromAi) {
		return TRIED_SOMETHING;
	}
	const name = await sayableItemName(ctx, tool.tool.name, {
		name: shown.kit,
		needs: kit.needs,
	});
	return name ? tried(name) : TRIED_SOMETHING;
}
