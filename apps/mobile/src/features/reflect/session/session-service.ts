import type {
	EntryType,
	ReflectionStateName,
} from "@/features/reflect/session/types";

const RETRY_AFTER = /"retryAfter"\s*:\s*([\d.]+)/;

type ServerEntryType =
	| "open_prompt"
	| "guided_entry"
	| "word_cloud"
	| "body_scan"
	| "voice"
	| "talk";

export type ServerSessionState =
	| "initiated"
	| "input_received"
	| "processing"
	| "mirror_delivered"
	| "confirmed"
	| "path_selected"
	| "path_in_progress"
	| "completed"
	| "abandoned"
	| "error";

const ENTRY_TYPE_MAP: Record<EntryType, ServerEntryType> = {
	hybrid: "guided_entry",
	scaffold: "word_cloud",
	typed: "open_prompt",
	voice: "voice",
};

export function mapEntryType(clientType: EntryType): ServerEntryType {
	return ENTRY_TYPE_MAP[clientType];
}

export function projectScreen(
	serverState: ServerSessionState,
	localScreen: ReflectionStateName,
	escalationTriggered: boolean
): ReflectionStateName | null {
	switch (serverState) {
		case "initiated":
		case "input_received":
			return null;
		case "processing":
			return "processing";
		case "mirror_delivered":
			if (
				localScreen === "clarify" ||
				localScreen === "gave-up" ||
				localScreen === "path-selection"
			) {
				return null;
			}
			return escalationTriggered ? "escalation" : "mirror";
		case "confirmed":
			return "path-selection";
		case "path_selected":
		case "path_in_progress":
			return null;
		case "error":
			return "error";
		case "completed":
		case "abandoned":
			return null;
		default:
			// A state newer than this build (the backend ships first): stay put.
			return null;
	}
}

/** An open session this far along has a screen of its own, which covers a new one's. */
export function takesScreen(serverState: ServerSessionState): boolean {
	return projectScreen(serverState, "idle", false) !== null;
}

/** An open session this far along has no screen of its own, so they may write a new one. */
export function leavesWriting(serverState: ServerSessionState): boolean {
	return (
		serverState !== "completed" &&
		serverState !== "abandoned" &&
		!takesScreen(serverState)
	);
}

export function isMaxRefinementError(error: unknown): boolean {
	const data = (error as { data?: { code?: string } } | null)?.data;
	if (data?.code === "max_refinement_turns") {
		return true;
	}
	// DEPRECATED(remove-after: backend always sends max_refinement_turns code):
	// message-substring fallback for the pre-ConvexError server throw.
	return (
		error instanceof Error && error.message.includes("Maximum refinement turns")
	);
}

export function isRateLimitMessage(message: string): boolean {
	return (
		message.includes("You've been reflecting a lot") ||
		message.includes("limit for reflections")
	);
}

export function extractErrorMessage(error: unknown): string {
	if (error instanceof Error) {
		// Production scrubs the message to "Server Error"; only ConvexError `data`
		// crosses the wire. The message check stays for dev.
		const raw = (error as { data?: unknown }).data;
		const data: { kind?: string; retryAfter?: number; code?: string } =
			typeof raw === "object" && raw !== null ? raw : {};
		if (data.kind === "RateLimited" || error.message.includes("RateLimited")) {
			const retryMinutes =
				typeof data.retryAfter === "number"
					? Math.ceil(data.retryAfter / 60_000)
					: parseRetryAfter(error.message);
			if (retryMinutes !== null && retryMinutes > 0) {
				return `You've been reflecting a lot. Come back in ${retryMinutes} ${retryMinutes === 1 ? "minute" : "minutes"}.`;
			}
			return "You've been reflecting a lot. Take a moment and come back soon.";
		}
		if (
			data.code === "not_authenticated" ||
			error.message.includes("Not authenticated")
		) {
			return "Your session expired. Please sign in again.";
		}
		return "Something went wrong. You can try again when you are ready.";
	}
	return "Something unexpected happened.";
}

function parseRetryAfter(message: string): number | null {
	const match = message.match(RETRY_AFTER);
	if (!match) {
		return null;
	}
	return Math.ceil(Number.parseFloat(match[1]) / 60_000);
}
