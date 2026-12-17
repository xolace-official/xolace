import { createContext, type ReactNode, use } from "react";
import type { PlusStatus } from "@/features/purchases/plus-status";
import type { QuoteUi, ShareFmt } from "./motion/quote-ui";
import type { DailyQuoteSlot, OfferTrigger } from "./offer/daily-quote-offer";
import type { KeptCard, QuoteBackground, Reason } from "./quotes-model";
import type { ShareKind } from "./share/share-kind";
import { useQuotes } from "./use-quotes";

export interface QuotesState {
	active: boolean;
	background: QuoteBackground;
	/** `background` is the server's answer, not the one remembered on the phone. */
	backgroundSettled: boolean;
	backgrounds: readonly QuoteBackground[];
	initialUi?: Partial<QuoteUi>;
	kept: readonly KeptCard[];
	keptCount: number;
	lowPower: boolean;
	offerDailyQuote: boolean;
	plus: PlusStatus;
	quote: { title?: string; text: string } | null;
	reason: Reason;
	reply?: string;
	replyFlagged: boolean;
	replyReaches: boolean;
	resonated: boolean;
	saved: boolean;
	saveLocked: boolean;
	sending: boolean;
	soundOn: boolean;
	status: "loading" | "error" | "ready";
}

export type ReplyOutcome = "sent" | "flagged" | "failed";

export interface QuotesActions {
	answerOffer: (slot: DailyQuoteSlot | null) => Promise<string | null>;
	close: () => void;
	keptAt: (index: number) => void;
	offerShown: (trigger: OfferTrigger) => void;
	openPlus: (from: "keep" | "background" | "reason") => void;
	pickBackground: (b: QuoteBackground) => Promise<boolean>;
	/** Warms what a share will need (a loop's local copy) as the Share sheet opens. */
	prepareShare: () => void;
	reflect: (reply: string | undefined, flagged: boolean) => void;
	reply: (text: string) => Promise<ReplyOutcome>;
	retry: () => void;
	saveImage: (fmt: ShareFmt, kind?: ShareKind) => Promise<string | null>;
	setResonated: (on: boolean) => void;
	setSaved: (on: boolean) => Promise<boolean>;
	setSoundOn: (on: boolean) => void;
	shareImage: (fmt: ShareFmt, kind?: ShareKind) => Promise<string | null>;
	talk: () => void;
}

export interface QuotesScreenValue {
	actions: QuotesActions;
	state: QuotesState;
}

const Context = createContext<QuotesScreenValue | null>(null);

export function useQuotesScreen(): QuotesScreenValue {
	const v = use(Context);
	if (!v) {
		throw new Error("useQuotesScreen outside QuotesScreenData");
	}
	return v;
}

export function QuotesScreenData({
	initialUi,
	tappedQuoteId,
	children,
}: {
	initialUi?: Partial<QuoteUi>;
	tappedQuoteId?: string;
	children: ReactNode;
}) {
	const { state, actions } = useQuotes(tappedQuoteId);
	return (
		<Context value={{ actions, state: { ...state, initialUi } }}>
			{children}
		</Context>
	);
}

export function QuotesScreenProvider({
	value,
	children,
}: {
	value: QuotesScreenValue;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}
