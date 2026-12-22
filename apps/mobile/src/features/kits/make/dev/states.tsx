import type { DevState } from "@/dev/dev-state";
import { ItemSheet } from "../item/item-sheet";
import { MakeKitScreen } from "../make-screen";
import { StepScreen } from "../steps/step-screen";
import { FixtureMakeKit } from "./fixture-make";

const PAGE = { headerShown: true, title: "Make a kit" };

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "make-kit",
		options: PAGE,
		Screen: () => (
			<FixtureMakeKit>
				<MakeKitScreen />
			</FixtureMakeKit>
		),
		title: "Make a kit: the draft, two items to look at",
	},
	{
		id: "make-kit-pick",
		options: PAGE,
		Screen: () => (
			<FixtureMakeKit walking>
				<StepScreen step="pick" />
			</FixtureMakeKit>
		),
		title: "Make a kit: what's in it",
	},
	{
		id: "make-kit-words",
		options: PAGE,
		Screen: () => (
			<FixtureMakeKit walking>
				<StepScreen step="words" />
			</FixtureMakeKit>
		),
		title: "Make a kit: the words, one at a time",
	},
	{
		id: "make-kit-own-step",
		options: PAGE,
		Screen: () => (
			<FixtureMakeKit>
				<ItemSheet />
			</FixtureMakeKit>
		),
		title: "Make a kit: your own step, Add off",
	},
	{
		id: "make-kit-saved",
		options: PAGE,
		Screen: () => (
			<FixtureMakeKit phase="saved">
				<MakeKitScreen />
			</FixtureMakeKit>
		),
		title: "Make a kit: saved on a lighter day",
	},
	{
		id: "make-kit-failed",
		options: PAGE,
		Screen: () => (
			<FixtureMakeKit phase="failed">
				<MakeKitScreen />
			</FixtureMakeKit>
		),
		title: "Make a kit: the draft didn't come",
	},
];
