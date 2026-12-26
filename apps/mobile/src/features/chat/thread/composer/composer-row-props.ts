import type { Ref } from "react";
import type { Whose } from "../../outbox/drafts";

export interface FieldHandle {
	focus: () => void;
	/** Shows a text in place of the field's, and of a key that was pressed on that one: `keep` leaves what is there after it. */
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
	onSend: () => void;
	/** What the field holds as it opens. */
	starts: FieldText;
}
