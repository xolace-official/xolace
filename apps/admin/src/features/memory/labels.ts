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
