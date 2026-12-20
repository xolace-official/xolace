import { linkOpener } from "./link-openers";
import { type OpenerView, type OpenGate, openerStep } from "./open-gate";
import type { LinkKind } from "./pending-link-model";
import { takeNextPendingLink } from "./pending-links";

/**
 * What `PendingLinksOpener` does each time it looks: steps the gate for where
 * the app is and, when it may, opens the next kept link through its kind's
 * opener. Returns the gate to keep for the next look.
 */
export function openNextLink(
	gate: OpenGate,
	view: OpenerView,
	kinds: readonly LinkKind[],
	os: string
): OpenGate {
	const step = openerStep(gate, view, () => takeNextPendingLink(kinds, os));
	if (step.opened !== null) {
		linkOpener(step.opened.kindName)?.(step.opened.open);
	}
	return step.gate;
}
