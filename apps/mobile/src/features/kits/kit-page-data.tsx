import { createContext, type ReactNode, use } from "react";
import type { KitPageKit } from "@/components/support-kit/support-kit-model";
import type { KitPageFrom } from "@/lib/kit-analytics";
import { useKitPage } from "./use-kit-page";

export type KitPageState =
	| { phase: "loading" }
	/** Switched off, taken down, delisted, withdrawn, or never was. */
	| { phase: "closed" }
	| { phase: "ready"; isMaker: boolean; kit: KitPageKit };

export interface KitPageScreenData {
	actions: {
		getHelp: () => void;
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
export function useReadyKit(): { isMaker: boolean; kit: KitPageKit } {
	const { state } = useKitPageScreen();
	if (state.phase !== "ready") {
		throw new Error("useReadyKit before the kit loaded");
	}
	return state;
}
