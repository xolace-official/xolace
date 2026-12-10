import type { AdminFeedback } from "./labels";

/** A flag's words stay in Stream; any other item without words had them removed. */
export function FeedbackText({ item }: { item: AdminFeedback }) {
	if (item.kind === "flag") {
		return (
			<p className="text-ink-muted">
				A flagged chat message: its words are in Stream's moderation queue,
				under message <code>{item.messageId}</code>.
			</p>
		);
	}
	if (item.text === "") {
		return <p className="text-ink-muted">No words were kept with this item.</p>;
	}
	return <p className="whitespace-pre-wrap text-ink">{item.text}</p>;
}
