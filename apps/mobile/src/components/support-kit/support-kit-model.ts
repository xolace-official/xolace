import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { SUPPORT_KIT } from "@/components/support-kit/copy";

/**
 * What a support kit's card and page draw from the server's kit reads. Pure:
 * no React, no Convex. Explore's section and the kit's page both use it, so it
 * sits below the features (`src/components/support-kit`).
 */

export type KitsSection = NonNullable<
	FunctionReturnType<typeof api.kits.shelf.section>
>;
export type KitCard = KitsSection["kits"][number];
export type KitMaker = KitCard["maker"];
export type KitNeed = KitCard["needs"][number];
type Page = FunctionReturnType<typeof api.kits.page.get>;
export type KitPageKit = Exclude<Page, { kind: "closed" }>["kit"];
export type KitPageItem = KitPageKit["items"][number];

export const KNOWN_KINDS = [
	"exercise",
	"track",
	"read",
	"xolacer",
	"piece",
	"vent",
	"reflection",
	"plain",
] as const;
export type KnownKind = (typeof KNOWN_KINDS)[number];

/** A kind this build doesn't know draws as a plain item, never hidden (store-gap). */
export function knownKind(kind: string): KnownKind {
	return (KNOWN_KINDS as readonly string[]).includes(kind)
		? (kind as KnownKind)
		: "plain";
}

export const KIND_ICON = {
	exercise: { android: "air", ios: "wind" },
	piece: { android: "music_note", ios: "music.quarternote.3" },
	plain: { android: "edit_note", ios: "square.and.pencil" },
	read: { android: "menu_book", ios: "book" },
	reflection: { android: "self_improvement", ios: "sparkles" },
	track: { android: "music_note", ios: "music.note" },
	vent: { android: "graphic_eq", ios: "waveform" },
	xolacer: { android: "group", ios: "person.2" },
} as const satisfies Record<KnownKind, { android: string; ios: string }>;

/**
 * The fixed set of covers, each a wash-to-ink pair of theme tokens. A key this
 * build doesn't know draws the first one.
 */
const COVERS = {
	clay: ["danger-wash", "danger"],
	dawn: ["accent-wash", "accent"],
	dusk: ["heavy-wash", "heavy-ink"],
	ember: ["ember-wash", "ember"],
	fern: ["success-wash", "success"],
	stone: ["surface-secondary", "muted"],
} as const satisfies Record<string, readonly [string, string]>;
const DEFAULT_COVER = COVERS.dawn;

export function coverTokens(coverKey: string): readonly [string, string] {
	return Object.hasOwn(COVERS, coverKey)
		? COVERS[coverKey as keyof typeof COVERS]
		: DEFAULT_COVER;
}

type PersonCredit = Extract<
	NonNullable<KitMaker["credit"]>,
	{ kind: "person" }
>;

/** "Ama · KNUST", or "Ama" when their credit shows no campus. */
function personName(type: KitMaker["type"], credit: PersonCredit): string {
	const name =
		type === "xolacer"
			? SUPPORT_KIT.xolacer(credit.firstName)
			: credit.firstName;
	return credit.campus ? `${name} · ${credit.campus}` : name;
}

/** "Ama · KNUST", "With Campus Care", "Xolace team"; null when there's no credit to show. */
export function makerLine(maker: KitMaker): string | null {
	const { credit } = maker;
	if (!credit) {
		return null;
	}
	switch (credit.kind) {
		case "person":
			return personName(maker.type, credit);
		case "partner":
			return SUPPORT_KIT.withPartner(credit.name);
		case "team":
			return SUPPORT_KIT.team;
		case "former":
			return SUPPORT_KIT.former;
		default:
			return null;
	}
}

/** The maker's name inside a sentence; null for a credit this build doesn't know. */
function makerName({ credit, type }: KitMaker): string | null {
	switch (credit?.kind) {
		case "person":
			return personName(type, credit);
		case "partner":
			return credit.name;
		case "team":
		case "former":
			return SUPPORT_KIT.maker[credit.kind];
		default:
			return null;
	}
}

/**
 * The credit every remix carries, however much it changed (#1239): "Remixed
 * from ‹kit› by ‹maker›", or "Remixed from a kit on Xolace" while the server
 * sends no names. Null for a kit that isn't a remix.
 */
export function remixLine({
	remixOf,
}: Pick<KitCard, "remixOf">): string | null {
	if (!remixOf) {
		return null;
	}
	const { original } = remixOf;
	return original
		? SUPPORT_KIT.remixedFrom(original.name, makerName(original.maker))
		: SUPPORT_KIT.remixedFromAKit;
}

/** Xolacers and partners carry the vouched mark: it vouches for the person, not the results. */
export function vouchedMark(maker: KitMaker): string | null {
	if (maker.credit?.kind === "former") {
		return null;
	}
	if (maker.type === "partner") {
		return SUPPORT_KIT.vouchedByXolace;
	}
	return maker.type === "xolacer" ? SUPPORT_KIT.vouched : null;
}

/**
 * The maker of a kit shared by link, which Xolace hasn't checked (#1240): a
 * first name alone. "Xolacer" and the vouched mark are for a reviewed kit.
 */
export const uncheckedMaker = (maker: KitMaker): KitMaker => ({
	...maker,
	type: "user",
});

/** "Exams · 4 things to try". */
export function needsLine(needs: readonly KitNeed[], items: number): string {
	return [...needs.map((n) => n.label), SUPPORT_KIT.thingsToTry(items)].join(
		" · "
	);
}

/** "For the night before an exam…" from the maker's "for when…". */
export function forLine(forWhen: string): string {
	const trimmed = forWhen.trim();
	return `For ${trimmed.charAt(0).toLowerCase()}${trimmed.slice(1)}`;
}

/**
 * What an item is, as its card's kicker: "Exercise", "10-minute timer". No
 * "1 of 4": a kit's items are a set to pick from, not steps in order.
 */
export function itemKindLabel(item: KitPageItem): string {
	const kind = knownKind(item.kind);
	if (kind === "plain" && item.action?.kind === "timer") {
		return SUPPORT_KIT.timer(item.action.minutes);
	}
	if (kind === "plain" && item.action?.kind === "reach_out") {
		return SUPPORT_KIT.reachOut(item.action.slot);
	}
	return SUPPORT_KIT.kind[kind];
}
