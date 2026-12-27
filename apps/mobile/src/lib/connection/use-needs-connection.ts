import { useCantReachXolace } from "./use-connection";

export const NEEDS_CONNECTION = "Needs a connection";

/**
 * Why an action that needs the server can't be taken now, to say beside it as it is greyed.
 * Undefined while Xolace can be reached. What a person writes needs no server: it waits.
 */
export const useNeedsConnection = (): string | undefined =>
	useCantReachXolace() ? NEEDS_CONNECTION : undefined;
