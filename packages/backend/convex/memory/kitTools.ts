import type { Doc } from "../_generated/dataModel";

/**
 * Kit tools (#1189) live on the kit's own surfaces: the kit page, Your kits and
 * `markUsed`. Every other memory reader leaves them out: Talk, the tool sheet,
 * the profile, extraction's known items and its merges, What Xolace remembers
 * and its actions, the admin view and memory off's drain, so kit text never
 * becomes a fact about the person.
 *
 * `addKitTool` alone writes a kit tool, with `fromKit: true`; own items leave it
 * unset. Readers of own items query an index with `fromKit` undefined
 * (`by_emotionalProfileId_and_fromKit_and_latest`, `..._and_type_and_latest`),
 * so however many kits a person adds, none crowds out their own items.
 *
 * #1250 brings kit tools into Talk and the tool sheet, and changes here first:
 * those readers' index, lane embedding in `addKitTool` (#1234 took it out, so
 * recall never finds a kit tool), and a backfill of lane entries for kits added
 * before it.
 */
export const isKitTool = (item: Pick<Doc<"memory_items">, "fromKit">) =>
	item.fromKit === true;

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
