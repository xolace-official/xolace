import type { MemoryItemVersion } from "./types";

// How staff read a memory item's facts (#1085), in the glossary's words.

/** Where it came from: a session, a kit the user installed, or the user. */
export function sourceLabel(source: MemoryItemVersion["source"]): string {
	switch (source.kind) {
		case "session":
			return "Session";
		case "kit":
			return `Kit ${source.kitId} v${source.version}`;
		default:
			return "User";
	}
}

/** Whether they said it or Xolace guessed it. */
export const originLabel = (origin: MemoryItemVersion["origin"]) =>
	origin === "stated" ? "Stated" : "Guess";

export const STATUS_LABEL: Record<MemoryItemVersion["status"], string> = {
	confirmed: "Confirmed",
	declined: "Declined",
	suggested: "Not asked",
};

export const TYPE_LABEL: Record<MemoryItemVersion["type"], string> = {
	fact: "Fact",
	person: "Person",
	preference: "Preference",
	tool: "Tool",
};
