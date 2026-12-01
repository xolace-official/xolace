/** One talk's longest (15 min): with this much left, a talk isn't limited by it. */
export const TALK_CEILING_S = 15 * 60;
export const MIN_TALK_S = 3 * 60;
/** Talk time is credits, which refill on the user's local 1st (#966). */
export const TALK_TIME_RESETS = "Talk time refills on the 1st";

export function talkTimeLine(secondsLeft: number): string | null {
	if (secondsLeft >= TALK_CEILING_S) {
		return null;
	}
	if (secondsLeft < MIN_TALK_S) {
		return "Not enough talk time left for a talk this month. More on the 1st.";
	}
	return `About ${Math.floor(secondsLeft / 60)} minutes of talking left this month. More on the 1st.`;
}
