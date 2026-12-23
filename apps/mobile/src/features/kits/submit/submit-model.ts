import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import type {
	KitMaker,
	KitPageItem,
} from "@/components/support-kit/support-kit-model";
import { inKit, type MakeKit } from "../make/make-model";
import { KIT_SUBMIT } from "./copy";
import { type ShelfKit, toChange } from "./shelf-words";

/**
 * A kit on its way to the shelf (#1244): what's left before it can go, what the
 * shelf will show, and what a refusal means.
 */

export type Start = NonNullable<
	FunctionReturnType<typeof api.kits.review.start>
>;
export type Blocked = NonNullable<Start["blocked"]>;
type SubmitRefusal = Exclude<
	Extract<
		FunctionReturnType<typeof api.kits.review.submit>,
		{ ok: false }
	>["code"],
	"crisis" | "kept_wording"
>;

export const CONSENTS = ["everyone", "health", "licence"] as const;
export type Consent = (typeof CONSENTS)[number];
export type Consents = Record<Consent, boolean>;

/** What each one says of their kit: more for a Xolacer's, and one with a piece in it. */
export function consentWords(
	one: Consent,
	{ hasPiece, makerType }: Pick<Start, "hasPiece" | "makerType">
): string {
	const { consents } = KIT_SUBMIT;
	if (one === "everyone" && makerType === "xolacer") {
		return consents.everyoneXolacer;
	}
	return one === "licence" && hasPiece ? consents.licencePiece : consents[one];
}

/** What's left before it can be sent, first things first; null when nothing is. */
export function whatsLeft({
	consents,
	firstName,
	looking,
	shelf,
}: {
	consents: Consents;
	firstName: string;
	/** Xolace is still reading the words for what must change. */
	looking: boolean;
	shelf: ShelfKit;
}): string | null {
	const { left } = KIT_SUBMIT;
	if (looking) {
		return left.looking;
	}
	if (toChange(shelf).length > 0) {
		return left.words;
	}
	if (firstName.trim() === "") {
		return left.name;
	}
	return CONSENTS.every((one) => consents[one]) ? null : left.consents;
}

/** The credit as the shelf will show it; no name yet, no credit. */
export function previewMaker(
	type: KitMaker["type"],
	firstName: string,
	campus: string | null
): KitMaker {
	const name = firstName.trim();
	return name
		? {
				credit: {
					firstName: name,
					kind: "person",
					...(campus ? { campus } : {}),
				},
				type,
			}
		: { type };
}

/** The items as the kit's page will draw them. */
export const previewItems = (kit: MakeKit): KitPageItem[] =>
	inKit(kit).map(
		({
			action,
			contentKey,
			howToTell,
			key,
			kind,
			name,
			note,
			steps,
			whenToUse,
		}) => ({
			action,
			contentKey,
			howToTell,
			itemKey: key,
			kind,
			name,
			note,
			steps,
			whenToUse,
		})
	);

/** A refusal that stops the kit, or one that only this try hears of. */
export const submitRefusal = (
	code: SubmitRefusal
): { blocked: Blocked } | { say: string } =>
	Object.hasOwn(KIT_SUBMIT.blocked, code)
		? { blocked: code as Blocked }
		: { say: KIT_SUBMIT.say[code as Exclude<SubmitRefusal, Blocked>] };
