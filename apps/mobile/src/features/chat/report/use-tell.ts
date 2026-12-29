import { api } from "@xolace/backend/api";
import type { ChatReportReason } from "@xolace/backend/shared";
import { useAction } from "convex/react";
import type { Page } from "../asking/ask-model";
import type { Thread } from "../chat-model";
import type { TimelineItem } from "../item-text";
import type { ReportRoute } from "../paths";
import type { RequestRow } from "../requests/requests-model";

/** Sends a report of whatever the sheet is about: the server has an action for each. */
export function useTell() {
	const item = useAction(api.chat.reports.reportItem);
	const person = useAction(api.chat.reports.reportPerson);
	const asker = useAction(api.xolacers.beforeChat.reportAsker);
	const xolacer = useAction(api.xolacers.beforeChat.reportXolacer);
	return (
		{ conversationId, itemId, requestId, xolacerProfileId }: ReportRoute,
		said: {
			alsoBlock: boolean;
			clerkUserId: string;
			clientId: string;
			otherText?: string;
			reason: ChatReportReason;
		}
	) => {
		if (conversationId) {
			const chat = {
				...said,
				conversationId: conversationId as Thread["conversationId"],
			};
			return itemId
				? item({ ...chat, itemId: itemId as TimelineItem["itemId"] })
				: person(chat);
		}
		return requestId
			? asker({ ...said, requestId: requestId as RequestRow["id"] })
			: xolacer({
					...said,
					xolacerProfileId: xolacerProfileId as Page["xolacerProfileId"],
				});
	};
}
