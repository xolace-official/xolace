import { api } from "@xolace/backend/api";
import { useQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { Thread } from "../chat-model";
import type { TimelineItem } from "../item-text";

type ItemId = TimelineItem["itemId"];
type Around = NonNullable<FunctionReturnType<typeof api.chat.reads.around>>;

/** From text, so that React Compiler asks the same again: Convex loops on a new object each time. */
const asking = (conversationId: string | undefined, itemIds: string) =>
	Object.fromEntries(
		itemIds && conversationId
			? itemIds.split(" ").map((itemId) => [
					itemId,
					{
						args: { conversationId, itemId },
						query: api.chat.reads.around,
					},
				])
			: []
	);

/**
 * The part of the chat around each of these items, by its id: absent until the server says, and
 * null for one that can't be shown.
 */
export function useAround(
	conversationId: Thread["conversationId"] | undefined,
	itemIds: ItemId[]
): Record<string, Around | null | undefined> {
	const answers = useQueries(asking(conversationId, itemIds.join(" ")));
	const failed = Object.values(answers).find(
		(answer) => answer instanceof Error
	);
	if (failed) {
		throw failed;
	}
	return answers;
}

/** Parts that overlap, the newest first, as one. */
export function joined(parts: Around[]): Around | undefined {
	const [first] = parts;
	const last = parts.at(-1);
	const items = parts.flatMap(({ page }) => page);
	return (
		first &&
		last && {
			hasNewer: first.hasNewer,
			hasOlder: last.hasOlder,
			page: [...new Map(items.map((item) => [item.itemId, item])).values()],
		}
	);
}
