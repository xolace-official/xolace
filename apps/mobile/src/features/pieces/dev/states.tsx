import type { ComponentProps } from "react";
import type { DevState } from "@/dev/dev-state";
import { ComposerScreen } from "../composer-screen";
import { PIECES_COPY as C } from "../copy";
import { PiecesScreen } from "../pieces-screen";
import { FixturePieces } from "./fixture-pieces";
import {
	FAILED,
	FAILED_SUNG,
	LYRICS,
	MADE,
	ONE_ON_ITS_WAY,
	REFUSED,
	WAITING,
} from "./fixtures";

/** The composer on fixtures. */
const OnComposer = (
	props: Omit<ComponentProps<typeof FixturePieces>, "children">
) => (
	<FixturePieces {...props}>
		<ComposerScreen />
	</FixturePieces>
);

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "your-pieces",
		Screen: () => (
			<FixturePieces pieces={ONE_ON_ITS_WAY}>
				<PiecesScreen />
			</FixturePieces>
		),
		title: "Your pieces: one being made, two ready",
	},
	{
		id: "your-pieces-empty",
		Screen: () => (
			<FixturePieces pieces={[]}>
				<PiecesScreen />
			</FixturePieces>
		),
		title: "Your pieces: none yet",
	},
	{
		id: "composer",
		Screen: () => <OnComposer pieces={MADE} />,
		title: "Composer: two ready, 1,200 credits",
	},
	{
		id: "composer-busy",
		Screen: () => <OnComposer pieces={[WAITING, ...MADE]} />,
		title: "Composer: one piece at a time",
	},
	{
		id: "composer-short",
		Screen: () => <OnComposer pieces={MADE} total={80} />,
		title: "Composer: short of credits",
	},
	{
		id: "composer-limit",
		Screen: () => <OnComposer notice={C.limit} pieces={MADE} />,
		title: "Composer: ten pieces today",
	},
	{
		id: "composer-checks-spent",
		Screen: () => <OnComposer notice={C.checksSpent} pieces={MADE} />,
		title: "Composer: thirty words checks today",
	},
	{
		id: "composer-paused",
		Screen: () => (
			<OnComposer paused pieces={MADE} words="soft rain on a window" />
		),
		title: "Composer: Make paused by staff",
	},
	{
		id: "composer-offline",
		Screen: () => (
			<OnComposer
				pieces={ONE_ON_ITS_WAY}
				reach="offline"
				words="soft rain on a window"
			/>
		),
		title: "Composer: offline, one being made",
	},
	{
		id: "composer-cant-reach",
		Screen: () => (
			<OnComposer
				pieces={MADE}
				reach="cant_reach"
				words="soft rain on a window"
			/>
		),
		title: "Composer: Xolace out of reach",
	},
	{
		id: "your-pieces-offline",
		Screen: () => (
			<FixturePieces pieces={ONE_ON_ITS_WAY} reach="offline">
				<PiecesScreen />
			</FixturePieces>
		),
		title: "Your pieces: offline, one being made",
	},
	{
		id: "composer-price-changed",
		Screen: () => (
			<OnComposer
				notice={C.priceChanged(120)}
				pieces={MADE}
				quoted={{ lengthS: 60, price: 120 }}
			/>
		),
		title: "Composer: the price changed",
	},
	{
		id: "composer-failed",
		Screen: () => <OnComposer pieces={[FAILED, ...MADE]} />,
		title: "Composer: a piece that didn't come through",
	},
	{
		id: "composer-refused",
		Screen: () => <OnComposer pieces={[REFUSED, ...MADE]} />,
		title: "Composer: words our music partner turned away",
	},
	{
		id: "composer-words-refused",
		Screen: () => (
			<OnComposer
				notice={C.refused}
				pieces={MADE}
				words="Words Xolace won't make a piece from"
			/>
		),
		title: "Composer: words Xolace won't make a piece from",
	},
	{
		id: "composer-unavailable",
		Screen: () => (
			<OnComposer
				notice={C.unavailable}
				pieces={MADE}
				words="A slow cello under city rain"
			/>
		),
		title: "Composer: the words couldn't be checked",
	},
	{
		id: "composer-crisis",
		Screen: () => (
			<OnComposer care pieces={MADE} words="Words that sound really heavy" />
		),
		title: "Composer: the care sheet",
	},
	{
		id: "composer-lyrics",
		Screen: () => (
			<OnComposer
				lyrics={LYRICS}
				pieces={MADE}
				words="Warm acoustic guitar, gentle and hopeful"
			/>
		),
		title: "Composer: Lyrics on, with the maker's lyrics",
	},
	{
		id: "composer-draft-choice",
		Screen: () => (
			<OnComposer
				lyrics=""
				pieces={MADE}
				words="Warm acoustic guitar, gentle and hopeful"
			/>
		),
		title:
			"Composer: Draft for me with an empty lyrics field offers lyrics or polishing the description",
	},
	{
		id: "composer-draft-choice-lyrics",
		Screen: () => (
			<OnComposer
				lyrics={LYRICS}
				pieces={MADE}
				words="Warm acoustic guitar, gentle and hopeful"
			/>
		),
		title:
			"Composer: Draft for me offers new lyrics, finishing them or polishing the description",
	},
	{
		id: "composer-draft-choice-lyrics-only",
		Screen: () => <OnComposer lyrics={LYRICS} pieces={MADE} />,
		title:
			"Composer: Draft for me offers new lyrics or finishing them, with no description",
	},
	{
		id: "composer-drafting",
		Screen: () => (
			<OnComposer
				drafting
				pieces={MADE}
				words="Warm acoustic guitar, gentle and hopeful"
			/>
		),
		title: "Composer: Draft for me on its way",
	},
	{
		id: "composer-drafting-lyrics",
		Screen: () => (
			<OnComposer drafting draftingLyrics lyrics="" pieces={MADE} />
		),
		title:
			"Composer: Draft for me drafting lyrics, and the description with them",
	},
	{
		id: "composer-draft-kept",
		Screen: () => (
			<OnComposer
				notice={C.draft.kept}
				pieces={MADE}
				words="A slow cello under city rain"
			/>
		),
		title: "Composer: Draft for me didn't come back",
	},
	{
		id: "composer-failed-sung",
		Screen: () => <OnComposer pieces={[FAILED_SUNG, ...MADE]} />,
		title: "Composer: a sung piece that didn't come through",
	},
];
