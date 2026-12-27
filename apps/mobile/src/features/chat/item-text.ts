import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { COPY } from "./copy";

/** A timeline item as the server gives it. */
export type ServerItem = FunctionReturnType<
	typeof api.chat.reads.items
>["page"][number];

/** With its place in the thread (`thread/place.ts`): higher is further down. */
export type TimelineItem = ServerItem & { place: number };

/** What an item says, in the list's preview and in the thread. */
export function itemText(item: ServerItem, otherName: string): string {
	if (item.removed) {
		return item.removed === "deleted" && item.mine
			? COPY.removed.byYou
			: COPY.removed[item.removed];
	}
	if (item.type === "message") {
		return item.parts.map((part) => part.text).join("\n");
	}
	if (item.event?.kind === "accepted") {
		return item.mine ? COPY.event.youAccepted : COPY.event.accepted(otherName);
	}
	if (item.event?.kind === "asked_again") {
		return item.mine
			? COPY.event.youAskedAgain
			: COPY.event.askedAgain(otherName);
	}
	return item.fallbackText;
}
