// PROTOTYPE (#986): a finished piece's cover opens the full player with the native zoom
// (iOS 18+): the player grows out of the cover and shrinks back into it. Throwaway.
import { Link } from "expo-router";
import type { ReactElement } from "react";
import { canAppleZoom } from "@/lib/apple-zoom";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";

export function PlayerLink({
	id,
	ready,
	children,
}: {
	id: string;
	ready: boolean;
	children: ReactElement;
}) {
	const reduced = useEffectiveReducedMotion();
	if (!ready) {
		return children;
	}
	return (
		<Link
			asChild
			href={{ params: { id }, pathname: "/pieces-prototype-player" }}
		>
			<Link.Trigger withAppleZoom={!reduced && canAppleZoom()}>
				{children}
			</Link.Trigger>
		</Link>
	);
}
