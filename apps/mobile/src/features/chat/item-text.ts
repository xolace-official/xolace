import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { COPY } from "./copy";

export type TimelineItem = FunctionReturnType<
	typeof api.chat.reads.items
>["page"][number];

/** What an item says, in the list's preview and in the thread. */
export function itemText(item: TimelineItem, otherName: string): string {
	if (item.type === "message") {
		return item.parts.map((part) => part.text).join("\n");
	}
	if (item.event?.kind === "accepted") {
		return item.mine ? COPY.event.youAccepted : COPY.event.accepted(otherName);
	}
	return item.fallbackText;
}
