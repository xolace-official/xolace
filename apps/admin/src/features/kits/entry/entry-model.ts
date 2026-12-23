import type { api } from "@xolace/backend/api";
import { KIT_COVER_KEYS, KIT_LIMITS } from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";
import type { StaffKit } from "../all/kits-model";
import type { StaffItem } from "../queue/item-label";

/** A partner or team kit as an admin types it (#1246); `entry-args.ts` sends it. */

/** What items can open, by stable key. */
export type Content = FunctionReturnType<typeof api.admin.kitEntry.content>;

/** Every kind but a piece: that's its maker's own, and an entered kit has none. */
export const ENTRY_KINDS = [
	"plain",
	"exercise",
	"read",
	"track",
	"xolacer",
	"reflection",
	"vent",
] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

export interface ItemDraft {
	action: "none" | "reach_out" | "timer";
	contentKey: string;
	howToTell: string;
	/** Names the row while it's edited. */
	id: string;
	/** The item it was in the version before. */
	itemKey?: string;
	kind: EntryKind;
	minutes: string;
	name: string;
	note: string;
	slot: string;
	/** One a line. */
	steps: string;
	whenToUse: string;
}

export interface KitDraft {
	coverKey: string;
	forWhen: string;
	items: ItemDraft[];
	maker: "partner" | "team";
	name: string;
	needs: string[];
	partner: { approvedOn: string; keptAt: string; name: string };
}

const BLANK_ITEM: Omit<ItemDraft, "id"> = {
	action: "none",
	contentKey: "",
	howToTell: "",
	kind: "plain",
	minutes: "",
	name: "",
	note: "",
	slot: "",
	steps: "",
	whenToUse: "",
};

export const blankItem = (): ItemDraft => ({
	...BLANK_ITEM,
	id: crypto.randomUUID(),
});

export const blankKit = (): KitDraft => ({
	coverKey: KIT_COVER_KEYS[0],
	forWhen: "",
	items: Array.from({ length: KIT_LIMITS.itemsMin }, blankItem),
	maker: "team",
	name: "",
	needs: [],
	partner: { approvedOn: "", keptAt: "", name: "" },
});

const isEntryKind = (kind: string): kind is EntryKind =>
	ENTRY_KINDS.some((known) => known === kind);

function itemDraft(item: StaffItem): ItemDraft {
	const { action } = item;
	return {
		...BLANK_ITEM,
		action: action?.kind ?? "none",
		contentKey: item.contentKey ?? "",
		howToTell: item.howToTell,
		id: item.itemKey,
		itemKey: item.itemKey,
		kind: isEntryKind(item.kind) ? item.kind : "plain",
		minutes: action?.kind === "timer" ? String(action.minutes) : "",
		name: item.name,
		note: item.note ?? "",
		slot: action?.kind === "reach_out" ? action.slot : "",
		steps: item.steps.join("\n"),
		whenToUse: item.whenToUse,
	};
}

/**
 * The last version entered, to change; null when there is none to read. A
 * partner approves wording, not a kit, so their approval starts empty again.
 */
export function draftOf(
	kit: StaffKit
): { draft: KitDraft; from: StaffKit["versions"][number]["id"] } | null {
	const [last] = kit.versions;
	if (!last) {
		return null;
	}
	const sent = [...kit.reviews, ...kit.takenBack].find(
		({ versionId }) => versionId === last.id
	);
	const credit = sent?.credit ?? kit.credit;
	return {
		draft: {
			coverKey: last.coverKey,
			forWhen: last.forWhen,
			// One that was taken down can't go in again (#1248).
			items: last.items.filter(({ takenDown }) => !takenDown).map(itemDraft),
			maker: kit.maker.type === "partner" ? "partner" : "team",
			name: last.name,
			needs: last.needs.map(({ slug }) => slug),
			partner: {
				approvedOn: "",
				keptAt: "",
				name: credit?.kind === "partner" ? credit.name : "",
			},
		},
		from: last.id,
	};
}
