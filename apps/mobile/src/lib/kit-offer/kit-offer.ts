import type { api } from "@xolace/backend/api";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import type { Href } from "expo-router";

/** One kit item Xolace offers to try, on its own: a stress experiment (#1251). */
export type KitOffer = NonNullable<
	FunctionReturnType<typeof api.kits.soloOffer.get>["kitItem"]
>;

/** Where an offer is drawn: a check-in's next step, or the solo path. */
export type KitOfferPlace = FunctionArgs<
	typeof api.kits.experimentCard.shown
>["from"];

const ACRONYM = /^[A-Z]{2,}\b/;

/** The need inside a sentence: "Exams" as "exams", "ADHD" as it is. */
const needWord = (need: string) =>
	ACRONYM.test(need) ? need : need.charAt(0).toLowerCase() + need.slice(1);

/** "your exams kit", or "your kit" when it has no need in use. */
export const yourKit = ({ need }: Pick<KitOffer, "need">) =>
	need ? `your ${needWord(need)} kit` : "your kit";

/** The line under an offered item, the same wherever it's drawn. */
export const offerSub = (offer: Pick<KitOffer, "need">) =>
	`From ${yourKit(offer)} · I’ll ask how it went`;

/** Their kit's page, at the offered item: it has the steps and opens any kind. */
export const offerHref = ({ itemKey, kitId }: KitOffer): Href => ({
	params: { from: "installed", item: itemKey, kitId },
	pathname: "/kits/[kitId]",
});
