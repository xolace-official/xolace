import type { Ref } from "react";

export interface FieldHandle {
	/** Puts a message in the field to edit, ahead of what is typed there, and opens the keyboard. */
	putBack: (text: string) => void;
	/** Takes out what the field held when Send was pressed, and leaves any keys pressed since. */
	takeOut: () => Promise<string>;
}

export interface ComposerRowProps {
	canSend: boolean;
	field: Ref<FieldHandle>;
	/** Hears what the field holds, never with a message that has already been sent. */
	onChange: (text: string) => void;
	onSend: () => void;
}
