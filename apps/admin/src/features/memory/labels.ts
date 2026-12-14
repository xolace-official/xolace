import type { UserMemory } from "./types";

// How staff read a user's memory (#1085), in the glossary's words.

type Item = UserMemory["chains"][number]["versions"][number];
type Line = NonNullable<UserMemory["profile"]>["lines"][number];

/** Where it came from: a session, a kit the user installed, or the user. */
export function sourceLabel(source: Item["source"]): string {
	switch (source.kind) {
		case "session":
			return "Session";
		case "kit":
			return `Kit ${source.kitId} v${source.version}`;
		default:
			return "User";
	}
}

/** Whether they told it or Xolace guessed it. */
export const ORIGIN_LABEL: Record<Item["origin"], string> = {
	inferred: "Guess",
	stated: "Told",
};

export const STATUS_LABEL: Record<Item["status"], string> = {
	confirmed: "Confirmed",
	declined: "Declined",
	suggested: "Not asked",
};

export const TYPE_LABEL: Record<Item["type"], string> = {
	anticipated_moment: "Anticipated moment",
	fact: "Fact",
	person: "Person",
	preference: "Preference",
	tool: "Tool",
	upcoming_event: "Upcoming event",
};

export const SECTION_LABEL: Record<Line["section"], string> = {
	coming_up: "Coming up",
	goals: "Goals",
	helps: "What helps",
	lately: "Lately",
	people: "People",
	talk: "How to talk",
	weighs: "What weighs",
};

/** A session's kind: a Talk, or a reflection by any other way in. */
export const sessionKind = (
	entryType: UserMemory["sessions"][number]["entryType"]
) => (entryType === "talk" ? "Talk" : "Reflection");

/** Why no reader holds an item kept in memory, or null when one does. */
export function notHeldReason(item: Item, now: number): string | null {
	if (item.inReach) {
		return null;
	}
	if (!item.latest) {
		return "Older version";
	}
	if (item.status === "declined") {
		return "Declined";
	}
	if (item.expiresAt !== undefined && item.expiresAt <= now) {
		return "Expired";
	}
	return "Not held";
}

// Follow-ups (#1114): what each asked and how they answered.

type FollowUp = UserMemory["followUps"][number];

/** What a follow-up asks about; no kind stored is the mirror. */
export const ANCHOR_KIND_LABEL: Record<
	NonNullable<FollowUp["anchor"]["kind"]>,
	string
> = {
	event: "Upcoming event",
	mirror: "Mirror",
	told_item: "Told item",
	tool: "Tool",
};

/** The anchor's answer, as the app words it. */
export const ANCHOR_ANSWER_LABEL: Record<
	NonNullable<FollowUp["anchorAnswer"]>,
	string
> = {
	a_little: "A little",
	about_the_same: "About the same",
	better: "Better",
	didnt_get_to_it: "Didn't get to it",
	dreading_it: "Dreading it",
	harder: "Harder",
	heavier: "Heavier",
	helped: "It helped",
	lighter: "Lighter",
	mixed: "Mixed",
	moved: "It got moved",
	nervous: "Nervous",
	not_this_time: "Not this time",
	processed: "Worked through it",
	steady_enough: "Steady enough",
	still_here: "Still with it",
	was_hard: "It was hard",
	went_well: "It went well",
};

/** The response an answer reads as. */
export const RESPONSE_LABEL: Record<
	NonNullable<FollowUp["response"]>,
	string
> = {
	dismissed: "Dismissed",
	heavier: "Heavier",
	lighter: "Lighter",
	processed: "Worked through it",
	still_here: "Still with it",
	vent: "Let it out",
};
