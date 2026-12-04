import type { DevState } from "@/dev/dev-state";
import { ComposerScreen } from "../composer-screen";
import { PIECES_COPY as C } from "../copy";
import { PiecesScreen } from "../pieces-screen";
import { FixturePieces } from "./fixture-pieces";
import { FAILED, MADE, ONE_ON_ITS_WAY, REFUSED, WAITING } from "./fixtures";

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
		Screen: () => (
			<FixturePieces pieces={MADE}>
				<ComposerScreen />
			</FixturePieces>
		),
		title: "Composer: two ready, 1,200 credits",
	},
	{
		id: "composer-busy",
		Screen: () => (
			<FixturePieces pieces={[WAITING, ...MADE]}>
				<ComposerScreen />
			</FixturePieces>
		),
		title: "Composer: one piece at a time",
	},
	{
		id: "composer-short",
		Screen: () => (
			<FixturePieces pieces={MADE} total={80}>
				<ComposerScreen />
			</FixturePieces>
		),
		title: "Composer: short of credits",
	},
	{
		id: "composer-limit",
		Screen: () => (
			<FixturePieces notice={C.limit} pieces={MADE}>
				<ComposerScreen />
			</FixturePieces>
		),
		title: "Composer: ten pieces today",
	},
	{
		id: "composer-checks-spent",
		Screen: () => (
			<FixturePieces notice={C.checksSpent} pieces={MADE}>
				<ComposerScreen />
			</FixturePieces>
		),
		title: "Composer: thirty words checks today",
	},
	{
		id: "composer-paused",
		Screen: () => (
			<FixturePieces paused pieces={MADE} words="soft rain on a window">
				<ComposerScreen />
			</FixturePieces>
		),
		title: "Composer: Make paused by staff",
	},
	{
		id: "composer-price-changed",
		Screen: () => (
			<FixturePieces
				notice={C.priceChanged(120)}
				pieces={MADE}
				quoted={{ lengthS: 60, price: 120 }}
			>
				<ComposerScreen />
			</FixturePieces>
		),
		title: "Composer: the price changed",
	},
	{
		id: "composer-failed",
		Screen: () => (
			<FixturePieces pieces={[FAILED, ...MADE]}>
				<ComposerScreen />
			</FixturePieces>
		),
		title: "Composer: a piece that didn't come through",
	},
	{
		id: "composer-refused",
		Screen: () => (
			<FixturePieces pieces={[REFUSED, ...MADE]}>
				<ComposerScreen />
			</FixturePieces>
		),
		title: "Composer: words our music partner turned away",
	},
	{
		id: "composer-words-refused",
		Screen: () => (
			<FixturePieces
				notice={C.refused}
				pieces={MADE}
				words="Words Xolace won't make a piece from"
			>
				<ComposerScreen />
			</FixturePieces>
		),
		title: "Composer: words Xolace won't make a piece from",
	},
	{
		id: "composer-unavailable",
		Screen: () => (
			<FixturePieces
				notice={C.unavailable}
				pieces={MADE}
				words="A slow cello under city rain"
			>
				<ComposerScreen />
			</FixturePieces>
		),
		title: "Composer: the words couldn't be checked",
	},
	{
		id: "composer-crisis",
		Screen: () => (
			<FixturePieces care pieces={MADE} words="Words that sound really heavy">
				<ComposerScreen />
			</FixturePieces>
		),
		title: "Composer: the care sheet",
	},
];
