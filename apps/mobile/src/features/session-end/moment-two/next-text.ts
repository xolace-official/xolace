import { startOfDay } from "@/lib/date";
import { COPY } from "../copy";
import type {
	KindlingPitch,
	ListenerCard,
	NextCards,
	NextParts,
} from "../session-end-data";
import type { NextKey } from "../session-end-model";

const L = COPY.next.listener;

const DAY_MS = 86_400_000;
const midnight = (at: number) => startOfDay(new Date(at)).getTime();

/** When the next free kindling can come, in the device's days. */
export function nextFreeLine(at: number, now: number, locale?: string): string {
	// Rounded: a day the clocks change isn't 24 hours long.
	const days = Math.round((midnight(at) - midnight(now)) / DAY_MS);
	const { nextFree } = COPY.next.kfree;
	if (days <= 0) {
		return nextFree.today;
	}
	return days === 1
		? nextFree.tomorrow
		: nextFree.on(
				new Date(at).toLocaleDateString(locale, {
					day: "numeric",
					month: "short",
					weekday: "short",
				})
			);
}

function pitchText({ buyingMakesOne, nextFreeAt, now }: KindlingPitch) {
	const { makesOne, notToday } = COPY.next.kfree;
	const { sub, title } = buyingMakesOne ? makesOne : notToday;
	return nextFreeAt === null
		? { sub, title }
		: { sub: `${sub}. ${nextFreeLine(nextFreeAt, now)}.`, title };
}

const standingOf = (listener: ListenerCard): string =>
	`${listener.rating === undefined ? L.newXolacer : L.rated(listener.rating)}, ${listener.present ? L.hereNow : L.repliesInADay}`;

export function nextText(
	k: NextKey,
	cards: NextCards,
	partName: NextParts["partName"]
): { title: string; sub: string } | null {
	const { kfree, listener, unlock, upsell } = cards;
	if (k === "kfree" && kfree) {
		return pitchText(kfree);
	}
	if (k === "listener" && listener) {
		return {
			sub: L.sub,
			title: L.title(listener.name, listener.listensTo),
		};
	}
	if (k === "unlock" && unlock?.length) {
		return {
			sub: COPY.next.unlock.sub(unlock.length),
			title: COPY.next.unlock.title(unlock.map(partName)),
		};
	}
	if (k === "upsell" && upsell) {
		return {
			sub: COPY.next.upsell.sub,
			title: COPY.next.upsell.title(partName(upsell)),
		};
	}
	if (
		k === "kindling" ||
		k === "kindlingSettingUp" ||
		k === "listen" ||
		k === "letterRead" ||
		k === "letterWrite"
	) {
		return COPY.next[k];
	}
	return null;
}

export function nextLabel(
	k: NextKey,
	cards: NextCards,
	text: { title: string; sub: string } | null
): string {
	if (!text) {
		return COPY.next.loading;
	}
	if (k === "listener" && cards.listener) {
		return `${text.title}. ${standingOf(cards.listener)}. ${text.sub}`;
	}
	return `${text.title}. ${text.sub}`;
}
