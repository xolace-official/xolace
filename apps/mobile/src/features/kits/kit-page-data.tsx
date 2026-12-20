import { createContext, type ReactNode, use } from "react";
import type {
	KitPageItem,
	KitPageKit,
} from "@/components/support-kit/support-kit-model";
import type { KitPageFrom } from "@/lib/kit-analytics";
import type { InstalledKit } from "./kit-page-model";
import { useKitPage } from "./use-kit-page";

export type KitPageState =
	| { phase: "loading" }
	/** Switched off, taken down, delisted, withdrawn, or never was. */
	| { phase: "closed" }
	| {
			phase: "ready";
			/** Their copy, once they've added the kit; null before. */
			installed: InstalledKit | null;
			isMaker: boolean;
			kit: KitPageKit;
	  };

export interface KitPageScreenData {
	actions: {
		/** One tap, no dialog: adds the kit, or opens the copy they have. */
		add: () => void;
		getHelp: () => void;
		/** Opens what the item points at; a no-op for one that opens nothing. */
		openItem: (item: KitPageItem) => void;
		/** "Your kits" under You. */
		viewYourKits: () => void;
	};
	state: KitPageState;
}

const Context = createContext<KitPageScreenData | null>(null);

export function KitPageProvider({
	value,
	children,
}: {
	value: KitPageScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function KitPageData({
	kitId,
	from,
	children,
}: {
	kitId: string;
	from: KitPageFrom;
	children: ReactNode;
}) {
	return (
		<KitPageProvider value={useKitPage(kitId, from)}>
			{children}
		</KitPageProvider>
	);
}

export function useKitPageScreen(): KitPageScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useKitPageScreen outside KitPageData");
	}
	return value;
}

/** The ready page's kit, for parts that draw only once it has loaded. */
export function useReadyKit(): Extract<KitPageState, { phase: "ready" }> {
	const { state } = useKitPageScreen();
	if (state.phase !== "ready") {
		throw new Error("useReadyKit before the kit loaded");
	}
	return state;
}
