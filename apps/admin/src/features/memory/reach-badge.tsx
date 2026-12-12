import { Badge } from "@xolace/ui/components/badge";

/** Whether readers hold it: `held`, or why not. */
export function ReachBadge({
	held,
	notHeld,
}: {
	held: string;
	/** Why no reader holds it; null when one does. */
	notHeld: string | null;
}) {
	return notHeld === null ? (
		<Badge variant="mint">{held}</Badge>
	) : (
		<Badge variant="neutral">{notHeld}</Badge>
	);
}
