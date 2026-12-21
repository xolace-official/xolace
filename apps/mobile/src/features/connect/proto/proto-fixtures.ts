// PROTOTYPE (throwaway, #1275). Two inboxes: a camper who only seeks, and a Xolacer who
// also seeks once. Every preview kind and row state appears at least once.
import { type ProtoAnnouncement, type ProtoChat, TIME } from "./proto-model";

const { MINUTE, HOUR, DAY } = TIME;
export const proto = Date.now;

const chat = (
	over: Partial<ProtoChat> & Pick<ProtoChat, "id" | "name">
): ProtoChat => ({
	archived: false,
	at: proto() - HOUR,
	last: { kind: "none" },
	muted: null,
	role: "seeker",
	status: "open",
	unread: 0,
	...over,
});

const PHOTO = (n: number) => `https://i.pravatar.cc/150?img=${n}`;

export function seekerInbox(): ProtoChat[] {
	const now = proto();
	return [
		chat({
			at: now - 4 * MINUTE,
			id: "maya",
			last: {
				kind: "text",
				mine: false,
				text: "That sounds like a lot to carry. What helped last time it felt this heavy?",
			},
			name: "Maya",
			photo: PHOTO(47),
			present: true,
			unread: 2,
		}),
		chat({
			at: now - 52 * MINUTE,
			id: "kojo",
			last: {
				emoji: "🙏",
				kind: "reaction",
				mine: false,
				to: "Thank you for staying with me tonight",
			},
			name: "Kojo",
			photo: PHOTO(12),
		}),
		chat({
			at: now - 3 * HOUR,
			draft: "I think the walk actually help",
			id: "esi",
			last: {
				kind: "text",
				mine: true,
				read: true,
				text: "Going for a walk now",
			},
			name: "Esi",
			photo: PHOTO(45),
		}),
		chat({
			at: now - 20 * HOUR,
			id: "ren",
			last: {
				kind: "event",
				text: "Ren wrapped this up. Pick it back up anytime.",
			},
			name: "Ren",
			photo: PHOTO(33),
			status: "resting",
		}),
		chat({
			at: now - 2 * DAY,
			id: "ade",
			last: { kind: "none" },
			name: "Ade",
			photo: PHOTO(68),
			status: "requested",
		}),
		chat({
			at: now - 4 * DAY,
			id: "nana",
			last: { kind: "deleted", mine: false },
			muted: "on",
			name: "Nana",
			photo: PHOTO(9),
			unread: 1,
		}),
		chat({
			at: now - 6 * DAY,
			id: "tobi",
			name: "Tobi",
			photo: PHOTO(59),
			status: "declined",
		}),
		chat({
			archived: true,
			at: now - 12 * DAY,
			id: "lena",
			last: {
				kind: "text",
				mine: true,
				read: true,
				text: "Thanks again, really.",
			},
			name: "Lena",
			photo: PHOTO(25),
			status: "resting",
		}),
		// Unread under the fold, so D and E's "unread below" pill has something to point at.
		chat({
			at: now - 6 * DAY,
			id: "c-8817",
			last: {
				kind: "text",
				mine: false,
				text: "Hey, it's been a while. Could we talk again this week?",
			},
			name: "Camper8817",
			role: "xolacer",
			unread: 2,
		}),
		chat({
			archived: true,
			at: now - 30 * DAY,
			id: "sam",
			last: { kind: "event", text: "This chat has ended" },
			name: "Sam",
			photo: PHOTO(15),
			status: "ended",
		}),
	];
}

export function xolacerInbox(): ProtoChat[] {
	const now = proto();
	return [
		chat({
			at: now - 2 * MINUTE,
			id: "req-4821",
			name: "Camper4821",
			request: {
				asks: 1,
				expiresIn: "Expires in 23 h",
				from: "Camper4821",
				origin: "Just after a session",
			},
			role: "xolacer",
			status: "incoming",
		}),
		chat({
			at: now - 40 * MINUTE,
			id: "req-0937",
			name: "Camper0937",
			request: {
				asks: 2,
				expiresIn: "Expires in 9 h",
				from: "Camper0937",
				origin: "From your profile",
			},
			role: "xolacer",
			status: "incoming",
		}),
		chat({
			at: now - 6 * MINUTE,
			id: "c-1170",
			last: {
				kind: "text",
				mine: false,
				text: "I didn't go in today. I just couldn't.",
			},
			name: "Camper1170",
			role: "xolacer",
			typing: true,
			unread: 3,
		}),
		chat({
			at: now - 2 * HOUR,
			id: "c-5502",
			last: {
				kind: "text",
				mine: true,
				read: false,
				text: "No rush at all. I'm here when you're ready.",
			},
			name: "Camper5502",
			role: "xolacer",
		}),
		chat({
			at: now - 5 * HOUR,
			id: "c-3318",
			last: { kind: "removed" },
			muted: "8h",
			name: "Camper3318",
			role: "xolacer",
			unread: 4,
		}),
		chat({
			at: now - 9 * HOUR,
			id: "c-2291",
			last: { kind: "notSent", text: "…" },
			name: "Camper2291",
			role: "xolacer",
		}),
		chat({
			at: now - 26 * HOUR,
			id: "maya",
			last: { kind: "emoji", mine: false, text: "🌱" },
			name: "Maya",
			photo: PHOTO(47),
			present: true,
		}),
		chat({
			at: now - 3 * DAY,
			id: "c-7604",
			last: { kind: "event", text: "Camper7604 picked this back up" },
			name: "Camper7604",
			role: "xolacer",
		}),
		chat({
			at: now - 5 * DAY,
			id: "c-6012",
			last: { kind: "card", text: "Safety tips" },
			name: "Camper6012",
			role: "xolacer",
			status: "resting",
		}),
		// Unread under the fold, so D and E's "unread below" pill has something to point at.
		chat({
			at: now - 6 * DAY,
			id: "c-8817",
			last: {
				kind: "text",
				mine: false,
				text: "Hey, it's been a while. Could we talk again this week?",
			},
			name: "Camper8817",
			role: "xolacer",
			unread: 2,
		}),
		chat({
			archived: true,
			at: now - 9 * DAY,
			id: "c-4420",
			last: { kind: "event", text: "This chat has ended" },
			name: "Camper4420",
			role: "xolacer",
			status: "ended",
		}),
	];
}

export function announcements(): ProtoAnnouncement[] {
	const now = proto();
	return [
		{
			at: now - 7 * HOUR,
			id: "a1",
			text: "Huddles are coming in the new year: small groups, set times, a gentle guide.",
			title: "What's next at camp",
		},
		{
			at: now - 4 * DAY,
			id: "a2",
			text: "Chat is rebuilt from the ground up. Here's what changed.",
			title: "A new chat",
		},
	];
}

/** Draft copy, not the policy's wording: Moderation policy (#1267) owns the final text. */
export const SAFETY_TIPS = [
	{
		icon: "ear",
		text: "You're a peer, not a therapist. Listen first; you don't need to fix it.",
	},
	{
		icon: "lock.shield",
		text: "Keep it on Xolace. Never share your number, socials or where you are.",
	},
	{
		icon: "cross.case",
		text: "If they mention harm, tap Get help now. You don't have to carry it alone.",
	},
	{
		icon: "hand.raised",
		text: "You can wrap up, report or block at any time.",
	},
] as const;

/** What the seeker sees on their first view of an open chat (v1 feature cut). */
export const SEEKER_TIPS = [
	{
		icon: "person.2",
		text: "Xolacers are trained peers, not therapists or AI.",
	},
	{
		icon: "lock.shield",
		text: "Keep personal details to yourself: number, socials, where you live.",
	},
	{
		icon: "cross.case",
		text: "In danger right now? Get help now is always one tap away.",
	},
] as const;
