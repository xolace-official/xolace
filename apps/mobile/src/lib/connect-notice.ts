import { toast } from "@/components/shared/toast";
import { navigationHeld } from "@/lib/navigation-gate";

const TITLE = {
	answer: "There's an answer in Connect",
	news: "There's news in Connect",
	request: "There's a request in Connect",
} as const;
const BODY = "It's there when you're ready.";
export const NOTICE_MS = 4000;

/** What a tapped notification was about: a yes or a no, a request that ran out, or one to answer. */
export type Waits = keyof typeof TITLE;

/** The last one, and when it goes. Not by the clock, which can be set back. */
let last: { goneAt: number; what: Waits } | undefined;

/**
 * Only for a tap that led to Connect and left them where they were, over what must stay (`waits`,
 * #1420). It has no button: the chat list has no way back to what is in front. A second quick tap
 * leaves the same words up, so a screen reader reads them once. While the app lock holds them back
 * the first may be gone, and only the latest shows.
 */
export function showWaits(what: Waits, { silent }: { silent: boolean }): void {
	const now = performance.now();
	const isUp = last?.what === what && now < last.goneAt;
	if (isUp && !navigationHeld()) {
		return;
	}
	last = { goneAt: now + NOTICE_MS, what };
	toast(TITLE[what], { description: BODY, ms: NOTICE_MS, silent });
}
