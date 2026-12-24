import type { DevState } from "@/dev/dev-state";
import { ContentSheet } from "../item/content-sheet";
import { ItemSheet } from "../item/item-sheet";
import { MakeKitScreen } from "../make-screen";
import { StepScreen } from "../steps/step-screen";
import { FixtureMakeKit } from "./fixture-make";
import { DRAFT_FLAGS_ONLY } from "./fixtures";

const EXERCISES = [
	{ key: "let_it_land", line: "3 min", name: "Let it land" },
	{ key: "slow_exhale", line: "2 min", name: "Slow exhale" },
];
const PIECES = [
	{
		key: "p1",
		line: "Still being made",
		name: "Soft rain, slow piano",
		notReady: true,
	},
	{ key: "p2", name: "Morning Glass" },
];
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
		id: "make-kit-edit",
		options: { headerShown: true, title: "Edit your kit" },
		Screen: () => (
			<FixtureMakeKit from="edit">
				<MakeKitScreen />
			</FixtureMakeKit>
		),
		title: "Edit your kit: the kit as it is",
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
		id: "make-kit-when",
		options: PAGE,
		Screen: () => (
			<FixtureMakeKit walking>
				<StepScreen step="when" />
			</FixtureMakeKit>
		),
		title: "Make a kit: when it's for",
	},
	{
		id: "make-kit-name",
		options: PAGE,
		Screen: () => (
			<FixtureMakeKit walking>
				<StepScreen step="name" />
			</FixtureMakeKit>
		),
		title: "Make a kit: its name and cover",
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
		id: "make-kit-words-flag-only",
		options: PAGE,
		Screen: () => (
			<FixtureMakeKit draft={DRAFT_FLAGS_ONLY} walking>
				<StepScreen step="words" />
			</FixtureMakeKit>
		),
		title: "Make a kit: a flag with no wording to take",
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
		id: "make-kit-content",
		options: PAGE,
		Screen: () => (
			<FixtureMakeKit>
				<ContentSheet
					kind="exercise"
					loadMore={() => undefined}
					rows={EXERCISES}
					search=""
					setSearch={() => undefined}
				/>
			</FixtureMakeKit>
		),
		title: "Make a kit: adding an exercise",
	},
	{
		id: "make-kit-pieces",
		options: PAGE,
		Screen: () => (
			<FixtureMakeKit>
				<ContentSheet
					kind="piece"
					loadMore={() => undefined}
					rows={PIECES}
					search=""
					setSearch={() => undefined}
				/>
			</FixtureMakeKit>
		),
		title: "Make a kit: adding a piece, one still being made",
	},
	{
		id: "make-kit-start",
		options: PAGE,
		Screen: () => (
			<FixtureMakeKit from="scratch" phase="starting">
				<MakeKitScreen />
			</FixtureMakeKit>
		),
		title: "Make a kit: from scratch, when it's for",
	},
	{
		id: "make-kit-care",
		options: PAGE,
		Screen: () => (
			<FixtureMakeKit care from="scratch" phase="starting">
				<MakeKitScreen />
			</FixtureMakeKit>
		),
		title: "Make a kit: the care sheet",
	},
	{
		id: "make-kit-remix",
		options: PAGE,
		Screen: () => (
			<FixtureMakeKit from="remix" walking>
				<StepScreen step="pick" />
			</FixtureMakeKit>
		),
		title: "Make a kit: from a kit they have",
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
