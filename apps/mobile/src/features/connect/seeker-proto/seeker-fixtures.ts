// PROTOTYPE (throwaway, wayfinder "Asking for a Xolacer and rating a chat, the seeker's
// side", #1290). Never merge to dev. The roster and the refusals the backend already gives.

export interface ProtoXolacer {
	bio: string;
	/** At capacity or paused: not taking new chats. */
	full?: boolean;
	id: string;
	name: string;
	present: boolean;
	rating: string;
	since: string;
	tags: string[];
}

/** Amara first: the thread prototype's counterpart, so an accepted chat opens on her. */
export const XOLACERS: ProtoXolacer[] = [
	{
		bio: "I've had the 3am kind of anxious. I won't try to fix it, I'll just stay with you in it.",
		id: "proto-xolacer",
		name: "Amara",
		present: true,
		rating: "★ 4.9 · 32 chats rated",
		since: "Xolacer since March",
		tags: ["Anxiety", "Sleep", "Studies"],
	},
	{
		bio: "Lost my dad last year. Happy to talk about the parts nobody asks about.",
		id: "kojo",
		name: "Kojo",
		present: false,
		rating: "New Xolacer",
		since: "Xolacer since November",
		tags: ["Grief", "Family"],
	},
	{
		bio: "Loneliness lies about how many people would want to hear from you.",
		full: true,
		id: "esi",
		name: "Esi",
		present: false,
		rating: "★ 4.8 · 19 chats rated",
		since: "Xolacer since 2025",
		tags: ["Loneliness", "Studies"],
	},
];

/**
 * What the backend refuses a request with today. `seekerLimit` (3 chats open) and `pending`
 * (2 requests waiting) are about the seeker, so they apply to every Xolacer; `cooldown` and
 * `left` are about one pair, so the prototype applies them to whoever you open.
 */
export type Refusal = "none" | "seekerLimit" | "pending" | "cooldown" | "left";
export type Outcome = "requested" | "accepted" | "declined" | "expired";

export const REFUSALS: { key: Refusal; label: string }[] = [
	{ key: "none", label: "Can ask" },
	{ key: "seekerLimit", label: "3 chats open" },
	{ key: "pending", label: "2 waiting" },
	{ key: "cooldown", label: "Declined 2d ago" },
	{ key: "left", label: "They left" },
];

export interface RefusalCopy {
	action?: string;
	body: string;
	title: string;
	/** Whether the action goes to Connect (your chats) or back to the roster. */
	to?: "connect" | "roster";
}

export function refusalCopy(
	r: Exclude<Refusal, "none"> | "notTaking",
	name: string
): RefusalCopy {
	switch (r) {
		case "seekerLimit":
			return {
				action: "See your chats",
				body: "Let one of them rest, then you can ask someone new.",
				title: "You've got 3 chats going",
				to: "connect",
			};
		case "pending":
			return {
				action: "See your requests",
				body: "When one of them answers, or a request runs out after 2 days, you can ask someone else.",
				title: "You're waiting on 2 Xolacers",
				to: "connect",
			};
		case "cooldown":
			return {
				action: "Find someone else",
				body: `${name} couldn't take your last request. You can ask again in 5 days. Others on the roster have space now.`,
				title: "Not right now",
				to: "roster",
			};
		case "left":
			return {
				action: "Find someone else",
				body: `${name} left your last chat, so it can't be started again. Others on the roster are here.`,
				title: `You can't ask ${name} again`,
				to: "roster",
			};
		default:
			return {
				body: `${name} isn't taking new chats right now. Nothing to do with you.`,
				title: "Not taking new chats",
			};
	}
}

/** The primer's lines (today's four, tightened). Every take says these once, first time only. */
export const PRIMER = [
	{
		body: "A trained peer, not a therapist. They choose whether to accept, and it may take a while.",
		icon: "person",
		title: "A real person",
	},
	{
		body: "Block or report from the menu any time. Blocking can't be undone.",
		icon: "hand.raised",
		title: "You're in control",
	},
	{
		body: "Something urgent? Help is one tap away in every chat.",
		icon: "lifepreserver",
		title: "Help is always there",
	},
] as const;

/** A request runs out 48 hours after it's sent (Chat v1 plan, §6). */
export const LEFT_TO_ANSWER = "47h left";
