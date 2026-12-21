// PROTOTYPE (throwaway, #1271). A seeker's Xolacer chat across three days, carrying
// every bubble state, card and timeline event the thread has to draw.
import type { TimelineItem } from "./proto-model";

const MIN = 60_000;
const DAY = 1440 * MIN;

export const COUNTERPART = { id: "proto-xolacer", name: "Amara" };

export const INCOMING_LINES = [
	"I'm here. Take your time.",
	"That makes a lot of sense, honestly.",
	"What helped last time, even a little?",
	"🫶",
	"Can I ask what Sunday nights used to look like before all this?",
	"You don't have to have it figured out tonight.",
];

export function seedTimeline(now: number): TimelineItem[] {
	const t = (ago: number) => now - ago;
	return [
		{
			at: t(2 * DAY + 30 * MIN),
			id: "e1",
			kind: "event",
			text: "Amara accepted your request",
		},
		{ at: t(2 * DAY + 29 * MIN), card: "howToRespond", id: "c1", kind: "card" },
		{
			at: t(2 * DAY + 28 * MIN),
			id: "m1",
			kind: "message",
			mine: true,
			status: "read",
			text: "Hi. I don't really know how to start this.",
		},
		{
			at: t(2 * DAY + 27 * MIN),
			id: "m2",
			kind: "message",
			mine: true,
			status: "read",
			text: "Sunday nights are the worst. I start dreading Monday around six.",
		},
		{
			at: t(2 * DAY + 20 * MIN),
			id: "m3",
			kind: "message",
			mine: false,
			reactions: [{ emoji: "❤️", mine: true }],
			text: "Mine start around six too. What does the dread feel like for you?",
		},
		{
			at: t(2 * DAY + 18 * MIN),
			id: "m4",
			kind: "message",
			mine: true,
			status: "read",
			text: "Like I'm already behind before it starts. Like every email I didn't answer on Friday is sitting on my chest, and the longer I wait the heavier it gets, and then it's 1am and I haven't slept.",
		},
		{
			at: t(2 * DAY + 10 * MIN),
			id: "m5",
			kind: "message",
			mine: false,
			removed: true,
			text: "",
		},
		{
			at: t(DAY + 40 * MIN),
			id: "e2",
			kind: "event",
			text: "This chat is resting",
		},
		{
			at: t(DAY + 39 * MIN),
			id: "e3",
			kind: "event",
			text: "You picked this back up",
		},
		{
			at: t(DAY + 38 * MIN),
			id: "m6",
			kind: "message",
			mine: true,
			status: "read",
			text: "Sorry I disappeared. Tonight's bad again.",
		},
		{
			at: t(DAY + 30 * MIN),
			id: "m7",
			kind: "message",
			mine: false,
			replyTo: "m6",
			text: "No need to be sorry. I'm glad you came back.",
		},
		{
			at: t(DAY + 29 * MIN),
			deleted: true,
			id: "m8",
			kind: "message",
			mine: false,
			text: "",
		},
		{
			at: t(DAY + 28 * MIN),
			id: "m9",
			kind: "message",
			mine: true,
			status: "read",
			text: "I just don't see the point of any of it some days.",
		},
		{ at: t(DAY + 28 * MIN - 1), card: "crisis", id: "c2", kind: "card" },
		{
			at: t(DAY + 20 * MIN),
			id: "m10",
			kind: "message",
			mine: false,
			text: "Thank you for telling me that. Are you safe right now?",
		},
		{
			at: t(DAY + 15 * MIN),
			id: "m11",
			kind: "message",
			mine: true,
			reactions: [{ emoji: "🙏", mine: false }],
			status: "read",
			text: "Yeah. Just tired. Thank you for asking.",
		},
		{
			at: t(42 * MIN),
			id: "m12",
			kind: "message",
			mine: false,
			text: "How did today go?",
		},
		{
			at: t(40 * MIN),
			edited: true,
			id: "m13",
			kind: "message",
			mine: true,
			status: "read",
			text: "Better. I answered three of the emails.",
		},
		{
			at: t(39 * MIN),
			id: "m14",
			kind: "message",
			mine: true,
			status: "read",
			text: "🎉",
		},
		{
			at: t(30 * MIN),
			id: "m15",
			kind: "message",
			mine: false,
			reactions: [
				{ emoji: "❤️", mine: true },
				{ emoji: "😂", mine: false },
			],
			text: "Three is a lot when it's been heavy. That's real.",
		},
		{
			at: t(12 * MIN),
			id: "m16",
			kind: "message",
			mine: true,
			reason: "It looks like it shares contact details.",
			status: "blocked",
			text: "You can text me at 07700 900123 if that's easier",
		},
		{
			at: t(10 * MIN),
			id: "m17",
			kind: "message",
			mine: true,
			reason: "This chat is resting.",
			status: "notSent",
			text: "Are you still there?",
		},
		{
			at: t(4 * MIN),
			id: "m18",
			kind: "message",
			mine: true,
			status: "read",
			text: "Anyway. Thank you for tonight.",
		},
	];
}

/** #1290: the seeker's seat. Which take, and which moment of the chat it opens on. */
export type Take = "a" | "b" | "c";
export type SeekerStage = "first" | "rating";

/**
 * The seeker's thread. `first`: just accepted, nothing said yet, with the safety_tips card
 * where each take puts it (A before the accepted event, B after it, C as the empty thread's
 * hero). `rating`: the usual long thread (18 messages, past the 15 that rating needs), with
 * the seeker's card in place of the Xolacer's.
 */
export function seekerTimeline(
	now: number,
	take: Take,
	stage: SeekerStage
): TimelineItem[] {
	if (stage === "rating") {
		return seedTimeline(now).map((i) =>
			i.kind === "card" && i.card === "howToRespond"
				? { ...i, card: "safetyTips" }
				: i
		);
	}
	const event: TimelineItem = {
		at: now - 60_000,
		id: "e-accepted",
		kind: "event",
		text: `${COUNTERPART.name} accepted. Say hello when you're ready.`,
	};
	if (take === "c") {
		return [
			event,
			{ at: now - 59_000, card: "safetyHero", id: "c-hero", kind: "card" },
		];
	}
	const card: TimelineItem = {
		at: now - 59_000,
		card: "safetyTips",
		id: "c-tips",
		kind: "card",
	};
	return take === "a" ? [card, event] : [event, card];
}

export const CARD_COPY = {
	crisis: {
		body: "If you're thinking about ending your life, you can talk to someone right now, any time.",
		cta: "Get help now",
		title: "You don't have to carry this alone",
	},
	howToRespond: {
		body: "Listen first. Ask before advising. If they mention harm, share the help card.",
		cta: "Read the guide",
		title: "Only you can see this",
	},
	reportOutcome: {
		body: "We looked at what you reported and took action. Thanks for keeping Xolace kind.",
		cta: "OK",
		title: "About your report",
	},
	// Placeholder wording: slice B6 writes the real card.
	safetyHero: {
		body: "Amara is a trained peer, not a therapist. Keep your full name, address and socials to yourself. Long-press any message to report it. Help is one tap away, top right.",
		cta: "How chats stay safe",
		title: "You and Amara can talk now",
	},
	safetyTips: {
		body: "Amara is a trained peer, not a therapist. Keep your full name, address and socials to yourself. Long-press any message to report it. Help is one tap away, top right.",
		cta: "How chats stay safe",
		title: "Before you start",
	},
	warning: {
		body: "A message you sent broke the community rules. Another may restrict your chats.",
		cta: "Read the rules",
		title: "A warning from Xolace",
	},
} as const;
