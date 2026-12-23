import type { Id } from "@xolace/backend/dataModel";
import { createContext, type ReactNode, use } from "react";
import { useKitPeek } from "./use-kit-peek";

export interface KitPeek {
	actions: {
		add: (kitId: Id<"kits">) => void;
		report: (kitId: Id<"kits">) => void;
		sendLink: (kitId: Id<"kits">) => void;
	};
	state: {
		/** They have a copy, so its menu has no Add. */
		has: (kitId: Id<"kits">) => boolean;
		/** They made it, so its menu has no Report. */
		made: (kitId: Id<"kits">) => boolean;
	};
}

const Context = createContext<KitPeek | null>(null);

export function KitPeekProvider({
	value,
	children,
}: {
	value: KitPeek;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

/** Around any screen with shelf cards: the shelf, and Explore's section. */
export function KitPeekData({
	children,
	fromYourKits = false,
}: {
	children: ReactNode;
	/** The screen was opened from Your kits, so that's right under it. */
	fromYourKits?: boolean;
}) {
	return (
		<KitPeekProvider value={useKitPeek({ fromYourKits })}>
			{children}
		</KitPeekProvider>
	);
}

export function usePeek(): KitPeek {
	const value = use(Context);
	if (!value) {
		throw new Error("usePeek outside KitPeekData");
	}
	return value;
}
