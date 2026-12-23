import { createContext, type ReactNode, use } from "react";
import type { ShareAsk } from "./share-model";
import { useShareAsk } from "./use-share-ask";
import type { KitToShare } from "./use-share-kit";

export interface ShareAskScreenData {
	actions: {
		/** Agrees to what the sheet shows, and opens the phone's share sheet. */
		send: () => void;
		setFirstName: (name: string) => void;
	};
	state: {
		ask: ShareAsk;
		busy: boolean;
		firstName: string;
		/** To the team, to have a delisted kit's link opened again (#1247). */
		fix: boolean;
		ready: boolean;
	};
}

const Context = createContext<ShareAskScreenData | null>(null);

export function ShareAskProvider({
	value,
	children,
}: {
	value: ShareAskScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function ShareAskData({
	ask,
	children,
	fix,
	kit,
}: {
	ask: ShareAsk;
	children: ReactNode;
	fix: boolean;
	kit: KitToShare;
}) {
	return (
		<ShareAskProvider value={useShareAsk(kit, ask, fix)}>
			{children}
		</ShareAskProvider>
	);
}

export function useShareAskScreen(): ShareAskScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useShareAskScreen outside ShareAskData");
	}
	return value;
}
