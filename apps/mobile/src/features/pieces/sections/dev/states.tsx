import type { DevState } from "@/dev/dev-state";
import { ComposerScreen } from "../../composer-screen";
import { PIECES_COPY as C } from "../../copy";
import { FixturePieces } from "../../dev/fixture-pieces";
import { MADE } from "../../dev/fixtures";
import { planLines } from "../../words-model";
import { SectionsSheet } from "../sections-sheet";
import { FixtureSections } from "./fixture-sections";
import {
	PLAN_INSTRUMENTAL,
	PLAN_LONG,
	PLAN_SUNG,
	SUNG_DESCRIPTION,
} from "./fixtures";

const SHEET = { headerShown: false } as const;

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "sections-empty",
		options: SHEET,
		Screen: () => (
			<FixtureSections description={SUNG_DESCRIPTION}>
				<SectionsSheet />
			</FixtureSections>
		),
		title: "Sections: nothing drafted yet",
	},
	{
		id: "sections-keep-lyrics",
		options: SHEET,
		Screen: () => (
			<FixtureSections
				description={SUNG_DESCRIPTION}
				lyrics={planLines(PLAN_SUNG)}
			>
				<SectionsSheet />
			</FixtureSections>
		),
		title: "Sections: lyrics written, keep them or write new ones",
	},
	{
		id: "sections-offline",
		options: SHEET,
		Screen: () => (
			<FixtureSections description={SUNG_DESCRIPTION} reach="offline">
				<SectionsSheet />
			</FixtureSections>
		),
		title: "Sections: offline, nothing drafted yet",
	},
	{
		id: "sections-plan-offline",
		options: SHEET,
		Screen: () => (
			<FixtureSections
				description={SUNG_DESCRIPTION}
				plan={PLAN_SUNG}
				reach="offline"
			>
				<SectionsSheet />
			</FixtureSections>
		),
		title: "Sections: offline, a plan to edit",
	},
	{
		id: "sections-no-description",
		options: SHEET,
		Screen: () => (
			<FixtureSections description="">
				<SectionsSheet />
			</FixtureSections>
		),
		title: "Sections: no description to draft from",
	},
	{
		id: "sections-sung",
		options: SHEET,
		Screen: () => (
			<FixtureSections description={SUNG_DESCRIPTION} plan={PLAN_SUNG}>
				<SectionsSheet />
			</FixtureSections>
		),
		title:
			"Sections: a sung plan; Draft again keeps its lines or writes new ones",
	},
	{
		id: "sections-long",
		options: SHEET,
		Screen: () => (
			<FixtureSections description={SUNG_DESCRIPTION} plan={PLAN_LONG}>
				<SectionsSheet />
			</FixtureSections>
		),
		title: "Sections: eight parts, styles at the cap",
	},
	{
		id: "sections-instrumental",
		options: SHEET,
		Screen: () => (
			<FixtureSections
				description={SUNG_DESCRIPTION}
				plan={PLAN_INSTRUMENTAL}
				sung={false}
			>
				<SectionsSheet />
			</FixtureSections>
		),
		title: "Sections: an instrumental plan",
	},
	{
		id: "sections-draft-kept",
		options: SHEET,
		Screen: () => (
			<FixtureSections description={SUNG_DESCRIPTION} notice={C.draft.kept}>
				<SectionsSheet />
			</FixtureSections>
		),
		title: "Sections: the draft didn't come back",
	},
	{
		id: "composer-sections",
		Screen: () => (
			<FixturePieces
				lyrics=""
				pieces={MADE}
				sections={PLAN_SUNG}
				words={SUNG_DESCRIPTION}
			>
				<ComposerScreen />
			</FixturePieces>
		),
		title: "Composer: a plan kept, with Lyrics on",
	},
];
