import { canSendAgain } from "../thread/refusal";
import { useOutboxMessages } from "./unsent";

/** How many messages a sign-out would delete that could still be sent. */
export const useUnsentCount = (): number =>
	[...useOutboxMessages().values()].filter(
		({ refusal }) => !refusal || canSendAgain(refusal)
	).length;
