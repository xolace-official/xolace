import { api } from "@xolace/backend/api";
import { CHAT_V1_MOUNTED } from "./mounted";

/** What offers a Xolacer after a session. The server tells which chat a build has by which of these
 * it calls, and offers nobody who couldn't be asked from there (ADR 0019). */
export const SESSION_OFFER = CHAT_V1_MOUNTED
	? api.ai.xolacers.suggest.sessionOffer
	: api.ai.xolacers.suggest.sessionSuggestion;
