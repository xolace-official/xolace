import { KIT_WEB } from "./copy";
import type { PublicKit, PublicKitItem, PublicKitMaker } from "./read-kit-page";

/**
 * What a shelf kit's page draws, worded as the app words it
 * (`apps/mobile/src/components/support-kit/support-kit-model.ts`).
 */

type Kind = keyof typeof KIT_WEB.kind;

/** A kind this build doesn't know, or content that's gone, draws as a plain item. */
export const itemKind = (item: PublicKitItem): Kind =>
	!item.unavailable && Object.hasOwn(KIT_WEB.kind, item.kind)
		? (item.kind as Kind)
		: "plain";

/** "Exercise", "10-minute timer", "Reach out: someone who makes you laugh". */
export function itemLabel(item: PublicKitItem): string {
	if (item.unavailable) {
		return KIT_WEB.item.unavailable;
	}
	const kind = itemKind(item);
	if (kind === "plain" && item.action?.kind === "timer") {
		return KIT_WEB.timer(item.action.minutes);
	}
	if (kind === "plain" && item.action?.kind === "reach_out") {
		return KIT_WEB.reachOut(item.action.slot);
	}
	return KIT_WEB.kind[kind];
}

/** The maker's name: in full on the maker line, or inside a remix's credit. */
function makerName(
	{ credit, type }: PublicKitMaker,
	where: "line" | "credit"
): string | null {
	const line = where === "line";
	switch (credit?.kind) {
		case "person": {
			const name =
				type === "xolacer"
					? KIT_WEB.makerLine.xolacer(credit.firstName)
					: credit.firstName;
			return credit.campus ? `${name} · ${credit.campus}` : name;
		}
		case "partner":
			return line ? KIT_WEB.makerLine.partner(credit.name) : credit.name;
		case "team":
		case "former":
			return (line ? KIT_WEB.makerLine : KIT_WEB.maker)[credit.kind];
		default:
			return null;
	}
}

/** "Ama · KNUST", "With Campus Care", "Xolace team"; null with no credit to show. */
export const makerLine = (maker: PublicKitMaker) => makerName(maker, "line");

/** Xolacers and partners: it vouches for the person, not the results. */
export function vouchedMark({ credit, type }: PublicKitMaker): string | null {
	if (credit?.kind === "former") {
		return null;
	}
	if (type === "partner") {
		return KIT_WEB.vouchedByXolace;
	}
	return type === "xolacer" ? KIT_WEB.vouched : null;
}

/** "Remixed from ‹kit› by ‹maker›"; null for a kit that isn't a remix. */
export function remixLine({ remixOf }: PublicKit): string | null {
	if (!remixOf) {
		return null;
	}
	const { original } = remixOf;
	return original
		? KIT_WEB.remixedFrom(original.name, makerName(original.maker, "credit"))
		: KIT_WEB.remixedFromAKit;
}

/** "Exams · 4 things to try". */
export const needsLine = ({ items, needs }: PublicKit): string =>
	[...needs, KIT_WEB.thingsToTry(items.length)].join(" · ");

/** "For the night before an exam…" from the maker's "for when…". */
export function forLine(forWhen: string): string {
	const trimmed = forWhen.trim();
	return `For ${trimmed.charAt(0).toLowerCase()}${trimmed.slice(1)}`;
}
