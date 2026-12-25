import type { ComposerRowProps } from "./composer-row-props";
import { SolidRow } from "./solid-row";

/** `composer-row.ios.tsx` draws it in Liquid Glass where the phone has it. */
export function ComposerRow(props: ComposerRowProps) {
	return <SolidRow {...props} />;
}
