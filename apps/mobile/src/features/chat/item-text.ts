import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { COPY } from "./copy";

/** A timeline item as the server gives it. */
export type ServerItem = FunctionReturnType<
	typeof api.chat.reads.items
>["page"][number];

/** With its place in the thread (`thread/place.ts`): higher is further down. */
export type TimelineItem = ServerItem & { place: number };

/**
 * What a message's parts say. The server only adds kinds of part, so for one that this build
 * doesn't know it is the item's `fallbackText`, which says all of it in words.
 */
export const partsText = ({
	fallbackText,
	parts,
}: Pick<ServerItem, "fallbackText" | "parts">) =>
	parts.every((part) => part.type === "text")
		? parts.map((part) => part.text).join("\n")
		: fallbackText;

/** What an item says, in the list's preview and in the thread. */
export function itemText(item: ServerItem, otherName: string): string {
	if (item.removed) {
		return item.removed === "deleted" && item.mine
			? COPY.removed.byYou
			: COPY.removed[item.removed];
	}
	if (item.type === "message") {
		return partsText(item);
	}
	if (item.event?.quiet) {
		return COPY.event.quiet;
	}
	const kind = item.event?.kind;
	if (!(kind && Object.hasOwn(COPY.event, kind))) {
		return item.fallbackText;
	}
	const { they, you } = COPY.event[kind];
	return item.mine ? you : they(otherName);
}
