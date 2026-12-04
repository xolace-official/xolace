import type { DevState } from "@/dev/dev-state";
import {
	FixtureKeptSheet,
	FixtureMoreTalkTime,
	FixturePackPurchase,
	FixtureStyleSheet,
} from "./fixture-sheets";
import { FixtureTalk } from "./fixture-talk";
import { CREDITS, HELP, PACKS, START_ERROR } from "./fixtures";

const OWN_HEADER = { headerShown: false };

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "start",
		options: OWN_HEADER,
		Screen: () => <FixtureTalk micAsk />,
		title: "Start, first talk (Flux, Vesper)",
	},
	{
		id: "look-moss",
		options: OWN_HEADER,
		Screen: () => <FixtureTalk look="moss" micAsk />,
		title: "Moss landed",
	},
	{
		id: "voice-sample",
		options: OWN_HEADER,
		Screen: () => <FixtureTalk look="dusk" micAsk step="sample" voice="wren" />,
		title: "Wren’s sample playing, Dusk",
	},
	{
		id: "how-ember-talks",
		options: OWN_HEADER,
		Screen: FixtureStyleSheet,
		title: "How Ember talks",
	},
	{
		id: "whats-kept",
		options: OWN_HEADER,
		Screen: () => <FixtureKeptSheet />,
		title: "What’s kept",
	},
	{
		id: "mic-ask",
		options: OWN_HEADER,
		Screen: () => <FixtureTalk micAsk step="begin" />,
		title: "The mic ask (first talk, the system alert)",
	},
	{
		id: "start-to-talk",
		options: OWN_HEADER,
		Screen: () => <FixtureTalk step="begin" />,
		title: "Start → talk, opening in Companion",
	},
	{
		id: "companion-speaking",
		options: OWN_HEADER,
		Screen: () => (
			<FixtureTalk seed={{ holdMs: 6000, presence: "Speaking", shown: 3 }} />
		),
		title: "Companion view, Ember speaking",
	},
	{
		id: "conversation",
		options: OWN_HEADER,
		Screen: () => <FixtureTalk seed={{ shown: 4 }} view="conversation" />,
		title: "Conversation view",
	},
	{
		id: "wrap-up",
		options: OWN_HEADER,
		Screen: () => <FixtureTalk seed={{ late: true, shown: 3 }} />,
		title: "The wrap-up clock",
	},
	{
		id: "menu",
		options: OWN_HEADER,
		Screen: () => <FixtureTalk seed={{ shown: 3 }} />,
		title: "Mid-talk: open the ⋯ menu",
	},
	{
		id: "leaving",
		options: OWN_HEADER,
		Screen: () => <FixtureTalk seed={{ shown: 3 }} step="leave" />,
		title: "Leaving",
	},
	{
		id: "help",
		options: OWN_HEADER,
		Screen: () => (
			<FixtureTalk help={HELP.elevated} look="theme" seed={{ shown: 3 }} />
		),
		title: "Help at elevated",
	},
	{
		id: "help-crisis",
		options: OWN_HEADER,
		Screen: () => <FixtureTalk help={HELP.crisis} seed={{ shown: 3 }} />,
		title: "Help at crisis: people who can help",
	},
	{
		id: "no-time",
		options: OWN_HEADER,
		Screen: () => <FixtureTalk credits={CREDITS.low} />,
		title: "Out of talk time: More talk time",
	},
	{
		id: "more-talk-time",
		options: OWN_HEADER,
		Screen: () => <FixtureMoreTalkTime plus="free" />,
		title: "More talk time, free: Xolace+",
	},
	{
		id: "more-talk-time-plus",
		options: OWN_HEADER,
		Screen: () => <FixtureMoreTalkTime plus="plus" />,
		title: "More talk time, Plus out of credits",
	},
	{
		id: "more-talk-time-packs",
		options: OWN_HEADER,
		Screen: () => <FixtureMoreTalkTime packs={PACKS} plus="free" />,
		title: "More talk time, free: Xolace+ and credit packs",
	},
	{
		id: "more-talk-time-packs-plus",
		options: OWN_HEADER,
		Screen: () => <FixtureMoreTalkTime packs={PACKS} plus="plus" />,
		title: "More talk time, Plus: credit packs only",
	},
	{
		id: "more-credits-piece",
		options: OWN_HEADER,
		Screen: () => <FixtureMoreTalkTime for="piece" packs={PACKS} plus="free" />,
		title: "More credits, from a piece: Xolace+ and credit packs",
	},
	{
		id: "more-talk-time-buying",
		options: OWN_HEADER,
		Screen: () => <FixturePackPurchase step="buying" />,
		title: "Buying a pack: store sheet up",
	},
	{
		id: "more-talk-time-processing",
		options: OWN_HEADER,
		Screen: () => <FixturePackPurchase step="processing" />,
		title: "Pack bought: adding the minutes",
	},
	{
		id: "more-talk-time-arrived",
		options: OWN_HEADER,
		Screen: () => <FixturePackPurchase step="arrived" />,
		title: "Pack bought: minutes added",
	},
	{
		id: "more-talk-time-on-its-way",
		options: OWN_HEADER,
		Screen: () => <FixturePackPurchase step="on-its-way" />,
		title: "Pack bought: slow grant, on its way",
	},
	{
		id: "coming-back",
		options: OWN_HEADER,
		Screen: () => (
			<FixtureTalk credits={CREDITS.some} look="ember" voice="ash" />
		),
		title: "Coming back: 12 min left, Marigold, Ash",
	},
	{
		id: "opened-in-conversation",
		options: OWN_HEADER,
		Screen: () => <FixtureTalk step="begin" view="conversation" />,
		title: "Opened in Conversation: the face into the pill",
	},
	{
		id: "could-not-start",
		options: OWN_HEADER,
		Screen: () => <FixtureTalk error={START_ERROR} />,
		title: "A talk that couldn’t start",
	},
	{
		id: "ending",
		options: OWN_HEADER,
		Screen: () => <FixtureTalk seed={{ presence: "Ending…", shown: 5 }} />,
		title: "Ending…",
	},
];
