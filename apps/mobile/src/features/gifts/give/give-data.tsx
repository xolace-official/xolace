import { createContext, type ReactNode, use } from "react";
import type {
	GiftCardView,
	GivenRow,
	OffersView,
	SignView,
} from "./give-model";
import { useGive } from "./use-give";

export interface Give {
	actions: {
		buy: (productId: string) => void;
		/** Opens a gift in the list with its link, or closes it if it was open. */
		show: (giftId: string) => void;
		/** Opens the share sheet with a given gift's link and code. */
		share: (giftId: string) => void;
		copyCode: (giftId: string) => void;
		setName: (name: string) => void;
		setNote: (note: string) => void;
		closeCare: () => void;
	};
	state: {
		/** Null while no gift is for sale. */
		offers: OffersView | null;
		/** How a bought gift is going until its code shows. */
		status: string | null;
		/** The gift just bought, once recorded: its code and link. */
		card: GiftCardView | null;
		/** The gift opened in the list, shown in place with its link. */
		picked: GiftCardView | null;
		/** Undefined while the list loads. */
		given: readonly GivenRow[] | undefined;
		/** The name and note to sign the next gift with (#1026). */
		sign: SignView;
		/** A note read as a crisis: the care sheet is up. */
		care: boolean;
	};
}

const GiveContext = createContext<Give | null>(null);

export function GiveProvider({
	value,
	children,
}: {
	value: Give;
	children: ReactNode;
}) {
	return <GiveContext value={value}>{children}</GiveContext>;
}

/** Settings › Give a gift, filled from the backend and the store. */
export function GiveData({ children }: { children: ReactNode }) {
	return <GiveProvider value={useGive()}>{children}</GiveProvider>;
}

export function useGiveScreen(): Give {
	const value = use(GiveContext);
	if (!value) {
		throw new Error("useGiveScreen needs a GiveProvider above it");
	}
	return value;
}
