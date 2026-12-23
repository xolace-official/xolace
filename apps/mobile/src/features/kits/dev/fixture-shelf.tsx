import { useState } from "react";
import type { KitCard } from "@/components/support-kit/support-kit-model";
import { KitPeekProvider } from "../shelf/kit-peek-data";
import { ShelfProvider } from "../shelf/shelf-data";
import { type ShelfRead, shelfState, shownNeed } from "../shelf/shelf-model";
import { ShelfScreen } from "../shelf/shelf-screen";

/** The shelf on fixtures: no backend; the chips work, a card's menu does nothing. */
export function FixtureShelf({
	held,
	read,
	start = null,
}: {
	/** A kit they have, so its menu has no Add. */
	held?: KitCard;
	read: ShelfRead | undefined;
	/** The chip that's on at first. */
	start?: string | null;
}) {
	const [picked, setPicked] = useState(start);
	const need = shownNeed(read, picked);
	const kits = read?.newest.filter((kit) =>
		kit.needs.some(({ slug }) => slug === need)
	);
	return (
		<ShelfProvider
			value={{
				actions: { getHelp: () => undefined, pickNeed: setPicked },
				state: shelfState(read, need, kits),
			}}
		>
			<KitPeekProvider
				value={{
					actions: {
						add: () => undefined,
						report: () => undefined,
						sendLink: () => undefined,
					},
					state: { has: (kitId) => kitId === held?.id, made: () => false },
				}}
			>
				<ShelfScreen />
			</KitPeekProvider>
		</ShelfProvider>
	);
}
