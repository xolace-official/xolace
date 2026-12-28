import { api } from "@xolace/backend/api";

/**
 * What offers a Xolacer after a session. The server tells which chat a build has by which of these
 * it calls, and offers nobody who couldn't be asked from there (ADR 0019). The variable is the one
 * that mounts Chat v1 (`features/chat/mounted.ts`), read again as features don't import each other.
 */
export const SESSION_OFFER =
	process.env.EXPO_PUBLIC_CHAT_V1 === "1"
		? api.ai.xolacers.suggest.sessionOffer
		: api.ai.xolacers.suggest.sessionSuggestion;
