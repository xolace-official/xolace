import type { Ref } from "react";
import type { Whose } from "../../outbox/drafts";

export interface FieldHandle {
	focus: () => void;
	/** Puts this at the cursor, in place of what is selected. */
	insert: (what: string) => void;
	/**
	 * Shows a text in place of the field's, and of a key that was pressed on that one, with the
	 * cursor at its end. `keep` leaves what is there after it.
	 */
	show: (text: string, whose: Whose, keep: boolean) => void;
	/** Takes out what the field held when Send was pressed, and leaves any keys pressed since. */
	takeOut: () => Promise<string>;
}

export interface FieldText {
	key: Whose;
	text: string;
}

export interface ComposerRowProps {
	canSend: boolean;
	field: Ref<FieldHandle>;
	/** Hears what the field holds, never with a message that has already been sent. */
	onChange: (text: string, whose: Whose) => void;
	/** The emoji button, in the field. */
	onEmoji: () => void;
	onSend: () => void;
	/** What the field holds as it opens. */
	starts: FieldText;
}

export const EMOJI_ICON = {
	android: "sentiment_satisfied",
	ios: "face.smiling",
} as const;
