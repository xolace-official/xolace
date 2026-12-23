import { createContext, type ReactNode, use } from "react";
import { useAppeal } from "./use-appeal";

export interface AppealScreenData {
	actions: {
		closeCare: () => void;
		send: (note: string) => void;
	};
	state: {
		/** The note reads as a crisis: the care sheet is open, and nothing was sent. */
		care: boolean;
		sending: boolean;
	};
}

const Context = createContext<AppealScreenData | null>(null);

export function AppealProvider({
	value,
	children,
}: {
	value: AppealScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function AppealData({
	children,
	kitId,
}: {
	children: ReactNode;
	kitId: string;
}) {
	return <AppealProvider value={useAppeal(kitId)}>{children}</AppealProvider>;
}

export function useAppealScreen(): AppealScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useAppealScreen outside AppealData");
	}
	return value;
}
