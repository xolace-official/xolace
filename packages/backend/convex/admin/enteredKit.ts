import type { Doc } from "../_generated/dataModel";

/** Whether it's a team or partner kit: one someone made never is, whoever is left of it. */
export const isEntered = (
	kit: Pick<Doc<"kits">, "makerType" | "makerUserId">
): boolean =>
	(kit.makerType === "team" || kit.makerType === "partner") &&
	kit.makerUserId === undefined;

/**
 * The needs a version puts its kit under. Those are the kit's, which the team
 * sets on the Shelf screen, but an admin enters a team or partner kit's with
 * each version (#1246), and they become the kit's when it's approved.
 */
export const needsOf = (
	kit: Doc<"kits">,
	version: Pick<Doc<"kit_versions">, "needs" | "reviewedAt">
): string[] =>
	isEntered(kit) && version.reviewedAt === undefined
		? version.needs
		: kit.needs;
