import type { DevState } from "@/dev/dev-state";
import { ComposerScreen } from "../composer-screen";
import { PIECES_COPY as C } from "../copy";
import { PiecesScreen } from "../pieces-screen";
import { FixturePieces } from "./fixture-pieces";
import { FAILED, MADE, ONE_ON_ITS_WAY, WAITING } from "./fixtures";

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
			<FixturePieces pieces={MADE} total={120}>
				<ComposerScreen />
			</FixturePieces>
		),
		title: "Composer: short of credits",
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
];
