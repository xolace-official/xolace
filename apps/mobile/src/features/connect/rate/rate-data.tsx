import { createContext, type ReactNode, use } from "react";
import { useRate } from "./use-rate";

export interface RateConversation {
	counterpartName: string;
	counterpartPhotoUrl?: string;
	myRating?: number;
}

export interface RateScreenData {
	actions: { send: (rating: number) => void; skip: () => void };
	/** `undefined` while loading; `null` when there is nothing to rate. */
	state: { conversation: RateConversation | null | undefined };
}

const Context = createContext<RateScreenData | null>(null);

export function RateProvider({
	value,
	children,
}: {
	value: RateScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function RateData({
	conversationId,
	children,
}: {
	conversationId: string;
	children: ReactNode;
}) {
	return (
		<RateProvider value={useRate(conversationId)}>{children}</RateProvider>
	);
}

export function useRateScreen(): RateScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useRateScreen outside RateData");
	}
	return value;
}
