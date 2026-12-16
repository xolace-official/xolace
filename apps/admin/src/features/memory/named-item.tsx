import { ORIGIN_LABEL, TYPE_LABEL } from "./labels";
import { ReachBadge } from "./reach-badge";
import type { UserMemory } from "./types";

/** An item a follow-up names, as memory keeps it; null once it doesn't. */
export type NamedItemEntry = UserMemory["followUps"][number]["anchor"]["item"];

/**
 * An item a follow-up names, with whether a reader holds it now. One
 * forgotten or purged since shows as gone: memory keeps no words of it.
 */
export function NamedItem({ item }: { item: NamedItemEntry }) {
	if (item === null) {
		return <p className="text-ink-muted italic">Forgotten or purged since</p>;
	}
	return (
		<div className="flex flex-wrap items-center gap-2">
			<span>{item.text}</span>
			<span className="text-ink-muted text-xs">
				{TYPE_LABEL[item.type]}, {ORIGIN_LABEL[item.origin]}, v{item.version}
				{item.latest ? "" : " (older)"}
			</span>
			<ReachBadge held="Held" notHeld={item.inReach ? null : "Not held"} />
		</div>
	);
}
