import type { Doc } from "../_generated/dataModel";
import { kitsEnabled } from "../kits/switch";

/**
 * Kit tools (#1189). `addKitTool` alone writes one, with `fromKit: true`; own
 * items leave it unset. This file is the one place that tells them apart.
 *
 * Where they show (#1250): beside the person's own tools wherever tools are
 * offered, ranked together by fit × weight (a kit tool starts at a confirmed
 * tool's weight, `KIT_TOOL_WEIGHT`): the check-in tool sheet and What helped?
 * (`toolsToOffer`), the fitting tools a card keeps (`fittingTools`, through the
 * tool lane), and Talk's tool block (`talk/remember.ts`). Each of those reads
 * through `mayShowTool`, so with `KITS_ENABLED` off none of them shows one, and
 * through the gate, so with personal memory off none shows at all.
 *
 * Where they never show: the memory profile, Talk's moment block, extraction's
 * known items and its merges, What Xolace remembers and its actions, the admin
 * view's items (its follow-ups show a credited one only as a kit item, never
 * by name) and memory off's drain, so kit text never becomes a fact about the
 * person. Those read an index with `fromKit` undefined
 * (`by_emotionalProfileId_and_fromKit_and_latest`, `..._and_type_and_latest`),
 * so however many kits a person adds, none crowds out their own items.
 *
 * Tool lane: `addKitTool` embeds each kit tool, and `backfillKitToolLane`
 * (`migrations.ts`) embeds those added before #1250. Memory off keeps the
 * entries, as it keeps the tools: they hold the maker's words, nothing learned
 * about the person, and the gate keeps every reader off them until memory is
 * back on. The kit purge deletes them (`kits/purge.ts`).
 */
export const isKitTool = (item: Pick<Doc<"memory_items">, "fromKit">) =>
	item.fromKit === true;

/** Whether a tool may be offered: their own always, a kit tool while kits are on. */
export const mayShowTool = (item: Pick<Doc<"memory_items">, "fromKit">) =>
	!isKitTool(item) || kitsEnabled();

type Source = Doc<"memory_items">["source"];
type Item = Pick<Doc<"memory_items">, "fromKit" | "source">;

/** A kit tool's source (its install, kit and item); null for any other item. */
export const kitSourceOf = (
	item: Item
): Extract<Source, { kind: "kit" }> | null =>
	isKitTool(item) && item.source.kind === "kit" ? item.source : null;

/** Where an item of their own came from; null for a kit tool. */
export const ownSourceOf = (
	item: Item
): Exclude<Source, { kind: "kit" }> | null =>
	isKitTool(item) || item.source.kind === "kit" ? null : item.source;

/** What `addKitTool` writes on a kit tool, and nothing else does. */
export const KIT_TOOL_MARK = { fromKit: true } as const;
