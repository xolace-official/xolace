import type { DevState } from "@/dev/dev-state";
import { FixtureKitPage } from "../../dev/fixture-kit-page";
import { FixtureYourKits } from "../../dev/fixture-your-kits";
import { FOUND, INSTALLED, REMIX_KIT } from "../../dev/fixtures";
import { YOUR_INSTALLED, YOUR_MADE } from "../../dev/fixtures-your-kits";
import { KIT_SUBMIT } from "../copy";
import { FixtureSubmit, FLAGGED } from "./fixture-submit";

const PAGE = { headerShown: true, title: "" };
const SUBMIT = { headerShown: true, title: KIT_SUBMIT.put };

const THEIRS = {
	...FOUND,
	installed: INSTALLED,
	isMaker: true,
	kit: REMIX_KIT,
};

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "kit-submit",
		options: SUBMIT,
		Screen: () => <FixtureSubmit />,
		title: "Put it on the shelf: nothing to change",
	},
	{
		id: "kit-submit-xolacer",
		options: SUBMIT,
		Screen: () => <FixtureSubmit makerType="xolacer" />,
		title: "Put it on the shelf: a Xolacer's, which links to their profile",
	},
	{
		id: "kit-submit-change",
		options: SUBMIT,
		Screen: () => <FixtureSubmit wording={FLAGGED} />,
		title: "Put it on the shelf: a name and two items to change",
	},
	{
		id: "kit-submit-looking",
		options: SUBMIT,
		Screen: () => <FixtureSubmit looking />,
		title: "Put it on the shelf: looking over the words",
	},
	{
		id: "kit-submit-age",
		options: SUBMIT,
		Screen: () => <FixtureSubmit blocked="age_required" />,
		title: "Put it on the shelf: date of birth first",
	},
	{
		id: "kit-submit-waiting",
		options: SUBMIT,
		Screen: () => <FixtureSubmit blocked="one_waiting" />,
		title: "Put it on the shelf: another kit is in review",
	},
	{
		id: "kit-submit-reviewed",
		options: SUBMIT,
		Screen: () => <FixtureSubmit blocked="already_reviewed" />,
		title: "Put it on the shelf: this version was looked at",
	},
	{
		id: "kit-submit-credit",
		options: SUBMIT,
		Screen: () => <FixtureSubmit blocked="already_reviewed" creditHelps />,
		title: "Put it on the shelf: changes asked, which a name may answer",
	},
	{
		id: "kit-submit-rejected",
		options: SUBMIT,
		Screen: () => <FixtureSubmit blocked="rejected" canAppeal />,
		title: "Put it on the shelf: turned down, with an appeal left",
	},
	{
		id: "kit-shelf-changed",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{ ...THEIRS, canEdit: true, canSubmit: true, onShelf: true }}
			/>
		),
		title: "Kit page: your shelf kit, with changes not sent",
	},
	{
		id: "kit-update-rejected",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...THEIRS,
					canEdit: true,
					onShelf: true,
					review: {
						canAppeal: true,
						note: "The new title promises too much.",
						reason: "health_claim",
						state: "update_rejected",
					},
				}}
			/>
		),
		title: "Kit page: your shelf kit, new version turned down",
	},
	{
		id: "kit-appeal-waiting",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{ ...THEIRS, review: { state: "appeal_waiting" } }}
			/>
		),
		title: "Kit page: your own kit, another look",
	},
	{
		id: "kit-content-asked",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...THEIRS,
					canEdit: true,
					onShelf: true,
					review: { reason: "content_gone", state: "content_changes_asked" },
				}}
			/>
		),
		title: "Kit page: your shelf kit, one item gone",
	},
	{
		id: "kit-nothing-left",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...THEIRS,
					canEdit: true,
					canShare: false,
					nothingLeft: true,
					onShelf: true,
					review: { reason: "content_gone", state: "content_changes_asked" },
				}}
			/>
		),
		title: "Kit page: your shelf kit, closed with nothing left",
	},
	{
		id: "kit-appeal-used",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...THEIRS,
					review: {
						appealUsed: true,
						reason: "health_claim",
						state: "rejected",
					},
				}}
			/>
		),
		title: "Kit page: your own kit, another look taken back",
	},
	{
		id: "kit-in-review",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage state={{ ...THEIRS, review: { state: "waiting" } }} />
		),
		title: "Kit page: your own kit, in review",
	},
	{
		id: "kit-changes-asked",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...THEIRS,
					canEdit: true,
					canSubmit: true,
					review: {
						note: "Could you take the tea out of the second one?",
						reason: "substances",
						state: "changes_asked",
					},
				}}
			/>
		),
		title: "Kit page: your own kit, changes asked for",
	},
	{
		id: "your-kits-reviewed",
		options: { headerShown: true, title: "Your kits" },
		Screen: () => (
			<FixtureYourKits
				reviewed={[
					{
						id: "n1",
						kind: "approved",
						kitId: "k1",
						kitName: "First week on campus",
					},
					{
						id: "n2",
						kind: "rejected",
						kitId: "k2",
						kitName: "Exam night, sorted",
						note: "The third item points to your sister.",
						reason: "names_person",
					},
				]}
				state={{
					installed: YOUR_INSTALLED,
					made: YOUR_MADE.map((row) => ({ ...row, state: "in_review" })),
					offer: null,
					phase: "ready",
				}}
			/>
		),
		title: "Your kits: news from the team, one in review",
	},
];
