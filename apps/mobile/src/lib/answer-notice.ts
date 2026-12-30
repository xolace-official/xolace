import { toast } from "@/components/shared/toast";
import { navigationHeld } from "@/lib/navigation-gate";

export const ANSWER_WAITS = {
	body: "It's there when you're ready.",
	ms: 4000,
	title: "There's an answer in Connect",
} as const;

/** When the last one goes. Not by the clock, which can be set back. */
let goneAt = 0;

/**
 * For a tapped yes or no that left them where they were (`answerWaits`, #1420). It has no button:
 * the chat list has no way back to what is in front. A second quick tap leaves the first one up,
 * so a screen reader reads it once. While the app lock holds them back the first may be gone, and
 * only the latest shows.
 */
export function showAnswerWaits({ silent }: { silent: boolean }): void {
	const now = performance.now();
	if (now < goneAt && !navigationHeld()) {
		return;
	}
	goneAt = now + ANSWER_WAITS.ms;
	toast(ANSWER_WAITS.title, {
		description: ANSWER_WAITS.body,
		ms: ANSWER_WAITS.ms,
		silent,
	});
}
