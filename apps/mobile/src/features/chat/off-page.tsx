import { Banned } from "./banned";
import type { Off } from "./chat-model";
import { Holding } from "./holding";

/** In the place of any of chat's screens, while there is no chat for them. */
export function OffPage({
	off,
	onCopy,
	onEmail,
	onHelp,
	top,
}: {
	off: Off;
	onCopy?: (text: string) => void;
	onEmail: () => void;
	onHelp: () => void;
	/** How much of the top a header covers, where it isn't the native one. */
	top?: number;
}) {
	return off.phase === "holding" ? (
		<Holding onHelp={onHelp} />
	) : (
		<Banned
			left={off.left}
			onCopy={onCopy}
			onEmail={onEmail}
			onHelp={onHelp}
			top={top}
		/>
	);
}
