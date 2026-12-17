import { createContext, type ReactNode, use } from "react";
import type { TrailView } from "./kindling-model";
import { useKindlingData } from "./use-kindling";

export interface Kindling {
	actions: {
		open: (id: string, again: boolean) => void;
		tend: (id: string) => Promise<boolean>;
		skip: (id: string) => Promise<boolean>;
		browse: (id: string) => void;
		/** Make one for this (#1010): the composer, prefilled for the twig. */
		make: (id: string) => void;
		/** A twig's card shows Make one for this (#1011); counted once per twig. */
		offerShown: (id: string) => void;
		/** The twig's own piece in the player (#1010); playing it to the end tends the twig. */
		playPiece: (id: string, again: boolean) => void;
		putOut: () => void;
		back: () => void;
	};
	state: {
		status: "loading" | "offline" | "none" | "ready";
		view: TrailView | null;
		held: string;
		matching: string | null;
	};
}

const KindlingContext = createContext<Kindling | null>(null);

export function KindlingProvider({
	value,
	children,
}: {
	value: Kindling;
	children: ReactNode;
}) {
	return <KindlingContext value={value}>{children}</KindlingContext>;
}

export function useKindling(): Kindling {
	const value = use(KindlingContext);
	if (!value) {
		throw new Error("useKindling needs a KindlingProvider above it");
	}
	return value;
}

export function KindlingData({ children }: { children: ReactNode }) {
	const value = useKindlingData();
	return <KindlingProvider value={value}>{children}</KindlingProvider>;
}
