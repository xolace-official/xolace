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
	if (item.event?.quiet) {
		return COPY.event.quiet;
	}
	if (item.event?.unnamed) {
		return COPY.event.unnamed;
	}
	const kind = item.event?.kind;
	if (!(kind && Object.hasOwn(COPY.event, kind))) {
		return item.fallbackText;
	}
	const { they, you } = COPY.event[kind];
	return item.mine ? you : they(otherName);
}
