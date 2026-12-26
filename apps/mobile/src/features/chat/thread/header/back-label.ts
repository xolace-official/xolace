import type { Unread } from "../../chat-model";
import { COPY } from "../../copy";

export const backLabel = (elsewhere?: Unread) =>
	elsewhere ? COPY.header.backWith(elsewhere.spoken) : COPY.header.back;
