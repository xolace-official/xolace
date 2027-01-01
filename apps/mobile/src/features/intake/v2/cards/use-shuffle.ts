import { useEffect, useState } from "react";
import { DECK_SIZE } from "@/features/intake/v2/cards/layout";

const FIRST_DEAL_MS = 480;
const DEAL_MS = 820;
const LIFTED_MS = 300;

export const wrap = (n: number) => ((n % DECK_SIZE) + DECK_SIZE) % DECK_SIZE;

/**
 * Moves the top card to the bottom, over and over, while the deck is sorting. Which paper is on
 * top then stays as it fell, so the deck never jumps when the questions arrive.
 */
export function useShuffle(running: boolean) {
	const [{ dealt, up }, setDeal] = useState({ dealt: 0, up: false });
	// biome-ignore lint/plugin/no-unreasoned-effect: timers that deal the cards round while the answer is read.
	useEffect(() => {
		if (!running) {
			return;
		}
		let timer: ReturnType<typeof setTimeout>;
		const putDown = () => {
			setDeal((deal) => ({ ...deal, up: false }));
			timer = setTimeout(lift, DEAL_MS - LIFTED_MS);
		};
		const lift = () => {
			setDeal((deal) => ({ dealt: deal.dealt + 1, up: true }));
			timer = setTimeout(putDown, LIFTED_MS);
		};
		timer = setTimeout(lift, FIRST_DEAL_MS);
		return () => {
			clearTimeout(timer);
			setDeal((deal) => ({ ...deal, up: false }));
		};
	}, [running]);
	return { dealt, lifted: up ? wrap(dealt - 1) : null };
}
