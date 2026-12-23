import type { StaffVersion } from "./review-model";

export type StaffItem = StaffVersion["items"][number];

/** The app's words for each kind (`apps/mobile/src/components/support-kit/copy.ts`). */
const KIND: Record<string, string> = {
	exercise: "Exercise",
	piece: "The maker's piece",
	plain: "Something to do",
	read: "Lantern read",
	reflection: "A reflection",
	track: "Track",
	vent: "A vent",
	xolacer: "A Xolacer",
};

/** What an item is, or does. */
export function kindLabel({
	action,
	kind,
}: Pick<StaffItem, "action" | "kind">): string {
	if (action?.kind === "timer") {
		return `${action.minutes}-minute timer`;
	}
	if (action?.kind === "reach_out") {
		return `Reach out: ${action.slot}`;
	}
	return KIND[kind] ?? kind;
}
