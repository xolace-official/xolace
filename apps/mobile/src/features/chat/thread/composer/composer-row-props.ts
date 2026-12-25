import type { Ref } from "react";
import type { Change } from "./draft";

export interface FieldHandle {
	setText: (text: string) => void;
	/** Takes a sent message out of the field and leaves any keys pressed after it. */
	takeOut: (sent: string) => void;
}

export interface ComposerRowProps {
	canSend: boolean;
	field: Ref<FieldHandle>;
	/** Answers with what belongs in the field, which is less than it held just after a send. */
	onChange: (change: Change) => string;
	onSend: () => void;
}
