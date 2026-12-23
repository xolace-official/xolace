import { KIT_SUBMIT } from "../submit/copy";

/** Every string on asking for another look at a rejection (#1245). */
export const APPEAL = {
	failed: KIT_SUBMIT.failed,
	line: "Someone else on the team will read your kit, within 3 days. You can ask once, even if you take it back, and what they decide is final.",
	note: {
		example: "The second item is about resting, not medicine.",
		hint: "Only the team reads this.",
		label: "What should they know?",
	},
	/** Why it didn't go. */
	say: {
		age_restricted: KIT_SUBMIT.blocked.age_restricted.body,
		closed: "This one can't be looked at again.",
		invalid: "Write a short note first.",
		maker_paused: "You can't send kits to the team right now.",
		one_waiting:
			"You have a kit in review already. Ask again once we've looked at it.",
		too_many: KIT_SUBMIT.say.too_many,
	},
	send: "Send it",
	sending: "Sending…",
	sent: KIT_SUBMIT.sent,
	title: KIT_SUBMIT.review.appeal,
} as const;
