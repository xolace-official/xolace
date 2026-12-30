import { type ComponentType, createElement, useState } from "react";
import { ArrivalsHost } from "@/features/achievements/arrival/arrivals-host";
import { ChatCacheHost } from "@/features/chat/cache/chat-cache-host";
import { AgeAskHost } from "@/features/connect/age-gate/age-ask-host";
import { FeedbackShake } from "@/features/feedback/shake/feedback-shake";
import { GiftSignatureHost } from "@/features/gifts/give/sign/gift-signature-host";
import { GiftLinkHost } from "@/features/gifts/link/gift-link-host";
import { GiftOfferHost } from "@/features/gifts/offer/gift-offer-host";
import { KitLinkHost } from "@/features/kits/link/kit-link-host";
import { useLaunch, useLaunchRevealed } from "@/features/launch/launch-store";
import { LateRiskHost } from "@/features/letters/late-risk-host";
import { LINK_KINDS } from "@/features/navigation/link-kinds";
import { isPresentedRoute } from "@/features/navigation/presented-routes";
import { ROOT_SCREENS } from "@/features/navigation/root-screens";
import { OfflineBannerHost } from "@/features/offline-banner/offline-banner-host";
import { GoneHost } from "@/features/peer-reflection/gone-host";
import { PieceNoticeHost } from "@/features/pieces/notice/notice-host";
import { WordsEraseHost } from "@/features/pieces/words-erase-host";
import { NowPlayingHost } from "@/features/player/now-playing/now-playing-host";
import { ReminderHandoverHost } from "@/features/quotes/reminders/reminder-handover-host";
import { OpenAskHost } from "@/features/ratings/open-ask-host";
import { OpeningQuestionsHost } from "@/features/reflect/session/use-opening-questions";
import { WidgetSyncHost } from "@/features/widgets/widget-sync-host";
import { useNavigationHeld } from "@/lib/navigation-gate";
import { LinkReferrerHost } from "@/lib/pending-links/link-referrer-host";
import { useLinkOpensFirst } from "@/lib/pending-links/pending-links";
import { PendingLinksOpener } from "@/lib/pending-links/pending-links-opener";
import { usePrivateScreens } from "@/lib/screen-privacy/use-private-screens";

export interface RootHost {
	readonly Host: ComponentType;
	readonly name: string;
}

function Arrivals() {
	return createElement(ArrivalsHost, { isPresented: isPresentedRoute });
}

function LateRisk() {
	return createElement(LateRiskHost, { isPresented: isPresentedRoute });
}

function OfflineBanner() {
	return createElement(OfflineBannerHost, { isPresented: isPresentedRoute });
}

function PieceNotice() {
	return createElement(PieceNoticeHost, { isPresented: isPresentedRoute });
}

/** A host may open a screen: the launch cover has gone and the app lock is open. */
function useUncovered() {
	const revealed = useLaunchRevealed();
	const held = useNavigationHeld();
	return revealed && !held;
}

/** Play's install referrer, read once for every link kind; the link opener waits for it. */
function LinkReferrer() {
	return createElement(LinkReferrerHost, { kinds: LINK_KINDS });
}

/** Opens kept links of every kind, one at a time, in `LINK_KINDS` order. */
function LinkOpener() {
	return createElement(PendingLinksOpener, {
		isPresented: isPresentedRoute,
		kinds: LINK_KINDS,
		uncovered: useUncovered(),
	});
}

function GiftOffer() {
	return createElement(GiftOfferHost, {
		isPresented: isPresentedRoute,
		linkFirst: useLinkOpensFirst(LINK_KINDS),
		uncovered: useUncovered(),
	});
}

function OpenAsk() {
	const [firstRun] = useState(() => useLaunch.getState().phase === "gone");
	return createElement(OpenAskHost, {
		firstRun,
		uncovered: useUncovered(),
	});
}

/** The blocked screens on show, for the app lock's screen privacy (#1141). */
function PrivateScreens() {
	usePrivateScreens(ROOT_SCREENS);
	return null;
}

export const ROOT_HOSTS: readonly RootHost[] = [
	// First, so a host that draws over every screen (the arrivals moment) covers the banner.
	{ Host: OfflineBanner, name: "offline-banner" },
	{ Host: Arrivals, name: "arrivals" },
	{ Host: GoneHost, name: "peer-reflections-gone" },
	{ Host: PieceNotice, name: "piece-notice" },
	{ Host: WordsEraseHost, name: "piece-words-erase" },
	{ Host: NowPlayingHost, name: "now-playing" },
	{ Host: AgeAskHost, name: "age-ask" },
	{ Host: LateRisk, name: "letters-late-risk" },
	{ Host: ReminderHandoverHost, name: "daily-quote-handover" },
	{ Host: FeedbackShake, name: "feedback-shake" },
	{ Host: OpenAsk, name: "open-ask" },
	{ Host: WidgetSyncHost, name: "widget-sync" },
	{ Host: LinkReferrer, name: "link-referrer" },
	{ Host: LinkOpener, name: "link-opener" },
	{ Host: GiftLinkHost, name: "gift-links" },
	{ Host: KitLinkHost, name: "kit-links" },
	{ Host: GiftOffer, name: "gift-offer" },
	{ Host: GiftSignatureHost, name: "gift-signature" },
	{ Host: ChatCacheHost, name: "chat-cache" },
	{ Host: OpeningQuestionsHost, name: "opening-questions" },
	{ Host: PrivateScreens, name: "private-screens" },
];
