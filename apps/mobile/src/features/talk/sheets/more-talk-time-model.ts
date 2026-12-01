import type { PlusStatus } from "@/features/purchases/plus-status";
import { TALK_COPY } from "../copy";

/** One way to more talk time. Packs join Plus here in #968. */
export type MoreTalkOffer = {
	kind: "plus";
	title: string;
	line: string;
	cta: string;
};

export type MoreTalkTime = {
	title: string;
	sub: string;
	offers: readonly MoreTalkOffer[];
	/** The close button: "Not now" beside an offer, "OK" with none. */
	done: string;
};

/**
 * What the "More talk time" sheet shows someone out of credits (#967): Plus
 * only to a free user, never to one who has it, nothing while it's unknown.
 */
export function moreTalkTime(plus: PlusStatus): MoreTalkTime {
	const { more } = TALK_COPY;
	const offers: MoreTalkOffer[] =
		plus === "free" ? [{ kind: "plus", ...more.plus }] : [];
	return {
		done: offers.length > 0 ? more.dismiss : more.ok,
		offers,
		sub: more.sub[plus],
		title: more.title,
	};
}
