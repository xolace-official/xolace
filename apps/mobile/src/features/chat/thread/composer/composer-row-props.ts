import type { Ref } from "react";

export interface FieldHandle {
	setText: (text: string) => void;
}

export interface ComposerRowProps {
	canSend: boolean;
	field: Ref<FieldHandle>;
	onChange: (text: string) => void;
	onSend: () => void;
}
