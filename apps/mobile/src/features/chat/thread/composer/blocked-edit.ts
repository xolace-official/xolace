import type { TimelineItem } from "../../item-text";

export interface BlockedMessage {
	itemId: TimelineItem["itemId"];
	text: string;
}

/** The blocked message the next send takes the place of. Emptying the field doesn't end it. */
export function blockedEdit() {
	let itemId: BlockedMessage["itemId"] | undefined;
	let inField = false;
	return {
		emptied: () => {
			inField = false;
		},
		/** Whether its text is to be put in the field: not if it is there already. */
		start: (next: BlockedMessage["itemId"]) => {
			const put = !inField || itemId !== next;
			itemId = next;
			inField = true;
			return put;
		},
		/** For the message being sent. */
		taken: () => {
			const replaced = itemId;
			itemId = undefined;
			inField = false;
			return replaced;
		},
	};
}
