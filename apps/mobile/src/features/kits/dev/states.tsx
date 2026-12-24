import type { Id } from "@xolace/backend/dataModel";
import type { DevState } from "@/dev/dev-state";
import { FixtureKitPage } from "./fixture-kit-page";
import { FixtureReport } from "./fixture-report";
import { FixtureShareAsk } from "./fixture-share-ask";
import { FixtureShelf } from "./fixture-shelf";
import { FixtureYourKits } from "./fixture-your-kits";
import {
	FILLED_CONTACTS,
	FOUND,
	GONE_KIT,
	INSTALLED,
	INSTALLED_EDITED,
	INSTALLED_FILLED,
	INSTALLED_PERSON,
	INSTALLED_REMOVED,
	REMIX_KIT,
	TEAM_KIT,
	XOLACER_KIT,
} from "./fixtures";
import { EMPTY_SHELF, SHELF } from "./fixtures-shelf";
import { MAKE_OFFER, YOUR_INSTALLED, YOUR_MADE } from "./fixtures-your-kits";

const PAGE = { headerShown: true, title: "" };
const SHELF_PAGE = { headerShown: true, title: "Kits" };

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "kit",
		options: PAGE,
		Screen: () => <FixtureKitPage state={FOUND} />,
		title: "Kit page: a team kit",
	},
	{
		id: "kit-xolacer",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...FOUND,
					kit: XOLACER_KIT,
					xolacerProfileId: "profile_ama" as Id<"emotional_profiles">,
				}}
			/>
		),
		title: "Kit page: a Xolacer's, unknown cover and item kind",
	},
	{
		id: "kit-remix",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{ ...FOUND, installed: INSTALLED, kit: REMIX_KIT }}
			/>
		),
		title: "Kit page: a remix, added, with its maker's piece",
	},
	{
		id: "kit-link-only",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{ ...FOUND, kit: REMIX_KIT, linkOnly: true, unchecked: true }}
			/>
		),
		title: "Kit page: someone else's, shared by link",
	},
	{
		id: "kit-person-made",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...FOUND,
					kit: REMIX_KIT,
					makerBlock: { blocked: false, name: "Kojo" },
				}}
			/>
		),
		title: "Kit page: a person's (⋯ Block Kojo)",
	},
	{
		id: "kit-maker-blocked",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...FOUND,
					installed: INSTALLED,
					kit: REMIX_KIT,
					makerBlock: { blocked: true, name: "Kojo" },
				}}
			/>
		),
		title: "Kit page: added, its maker blocked (⋯ Unblock Kojo)",
	},
	{
		id: "kit-yours-shared",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...FOUND,
					installed: INSTALLED,
					isMaker: true,
					kit: REMIX_KIT,
					linkOnly: true,
					sharing: true,
				}}
			/>
		),
		title: "Kit page: your own kit, shared by link",
	},
	{
		id: "kit-yours-unsent",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...FOUND,
					canEdit: true,
					installed: INSTALLED,
					isMaker: true,
					kit: REMIX_KIT,
					linkOnly: true,
					sharing: true,
					unsent: true,
				}}
			/>
		),
		title: "Kit page: your own kit, changed since you sent it",
	},
	{
		id: "kit-edited-item",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage state={{ ...FOUND, installed: INSTALLED_EDITED }} />
		),
		title: "Kit page: added, one item edited, one no longer in the kit",
	},
	{
		id: "kit-share-ask",
		Screen: () => (
			<FixtureShareAsk ask={{ firstName: true, flagged: 2, piece: true }} />
		),
		title: "Before you send it: name, two parts, a piece",
	},
	{
		id: "kit-share-ask-fix",
		Screen: () => (
			<FixtureShareAsk
				ask={{ firstName: false, flagged: 1, piece: true }}
				fix
			/>
		),
		title: "Before a closed link's fix goes to the team: one part, a piece",
	},
	{
		id: "kit-share-ask-unread",
		Screen: () => (
			<FixtureShareAsk
				ask={{ firstName: false, flagged: null, piece: false }}
			/>
		),
		title: "Before you send it: words not looked over",
	},
	{
		id: "kit-yours",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...FOUND,
					isMaker: true,
					kit: XOLACER_KIT,
					onShelf: true,
				}}
			/>
		),
		title: "Kit page: your own kit, on the shelf",
	},
	{
		id: "kit-yours-numbers",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...FOUND,
					howItsGoing: {
						addedBand: 60,
						helpedTenths: 7,
						remixedBand: 5,
						remixes: [
							{ id: "k_calm" as Id<"kits">, name: "Calm before class" },
							{ id: "k_dorm" as Id<"kits">, name: "First week in a dorm" },
						],
					},
					isMaker: true,
					onShelf: true,
				}}
			/>
		),
		title: "Kit page: your own kit, how it's going",
	},
	{
		id: "kit-yours-numbers-few",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...FOUND,
					howItsGoing: { remixes: [] },
					isMaker: true,
					onShelf: true,
				}}
			/>
		),
		title: "Kit page: your own kit, fewer than 5 have it",
	},
	{
		id: "kit-yours-delisted-report",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...FOUND,
					canEdit: true,
					canShare: false,
					delisted: { by: "report" },
					isMaker: true,
				}}
			/>
		),
		title: "Kit page: your own kit, off the shelf by a report",
	},
	{
		id: "kit-yours-delisted",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...FOUND,
					canEdit: true,
					canShare: false,
					canSubmit: true,
					delisted: {
						by: "team",
						note: "Take out the part about skipping dinner.",
						reason: "fasting",
					},
					isMaker: true,
				}}
			/>
		),
		title: "Kit page: your own kit, off the shelf by the team, changed since",
	},
	{
		id: "kit-yours-item-taken-down",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...FOUND,
					canEdit: true,
					canShare: false,
					delisted: {
						by: "team",
						item: "Skip dinner",
						paused: true,
						reason: "eating_disorders",
					},
					isMaker: true,
				}}
			/>
		),
		title: "Kit page: your own kit, one item taken down",
	},
	{
		id: "kit-yours-held-back",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...FOUND,
					canEdit: true,
					canShare: false,
					heldBack: {
						items: ["Skip dinner", "Walk until you're tired"],
						name: true,
					},
					isMaker: true,
				}}
			/>
		),
		title: "Kit page: your remix of a kit that was taken down",
	},
	{
		id: "kit-yours-taken-down",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...FOUND,
					canShare: false,
					isMaker: true,
					kit: { ...TEAM_KIT, items: [] },
					takenDown: {
						note: "It tells people where to buy pills.",
						reason: "illegal",
					},
				}}
			/>
		),
		title: "Kit page: your own kit, taken down",
	},
	{
		id: "kit-yours-delisted-link",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...FOUND,
					canEdit: true,
					canSendFix: true,
					canShare: false,
					delisted: {
						by: "team",
						linkFix: true,
						linkOnly: true,
						note: "Take out the part about skipping dinner.",
						reason: "fasting",
					},
					isMaker: true,
				}}
			/>
		),
		title: "Kit page: your own kit, its link closed by the team, changed since",
	},
	{
		id: "kit-yours-link-rejected",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...FOUND,
					canEdit: true,
					canShare: false,
					delisted: { by: "team", linkFix: true, linkOnly: true },
					isMaker: true,
					review: {
						canAppeal: true,
						reason: "fasting",
						state: "link_rejected",
					},
				}}
			/>
		),
		title: "Kit page: your own kit, its link staying closed",
	},
	{
		id: "kit-report",
		Screen: FixtureReport,
		title: "Report a kit: what's wrong, what could hurt, then keep or hide",
	},
	{
		id: "kit-installed",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...FOUND,
					canRemix: true,
					installed: INSTALLED,
					kit: GONE_KIT,
				}}
			/>
		),
		title: "Kit page: added, with an exercise that's gone",
	},
	{
		id: "kit-filled",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...FOUND,
					contacts: FILLED_CONTACTS,
					installed: INSTALLED_FILLED,
				}}
			/>
		),
		title: "Kit page: added, 25 min timer, a contact in the slot",
	},
	{
		id: "kit-person",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage state={{ ...FOUND, installed: INSTALLED_PERSON }} />
		),
		title: "Kit page: added, one of their people in the slot",
	},
	{
		id: "kit-removed-item",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage state={{ ...FOUND, installed: INSTALLED_REMOVED }} />
		),
		title: "Kit page: added, first item removed (Add it back)",
	},
	{
		id: "kit-removing-item",
		options: PAGE,
		Screen: () => (
			<FixtureKitPage
				state={{
					...FOUND,
					changing: { itemKey: "i2", kind: "remove" },
					installed: INSTALLED_REMOVED,
				}}
			/>
		),
		title: "Kit page: removing an item (the rest wait)",
	},
	{
		id: "kit-closed",
		options: PAGE,
		Screen: () => <FixtureKitPage state={{ phase: "closed" }} />,
		title: "Kit page: no longer available",
	},
	{
		id: "kit-loading",
		options: PAGE,
		Screen: () => <FixtureKitPage state={{ phase: "loading" }} />,
		title: "Kit page: loading",
	},
	{
		id: "kits-shelf",
		options: SHELF_PAGE,
		Screen: () => <FixtureShelf held={SHELF.newest[0]} read={SHELF} />,
		title: "Kits shelf: every rail (they have the first new one)",
	},
	{
		id: "kits-shelf-need",
		options: SHELF_PAGE,
		Screen: () => <FixtureShelf read={SHELF} start="cant-sleep" />,
		title: "Kits shelf: one need's kits",
	},
	{
		id: "kits-shelf-empty",
		options: SHELF_PAGE,
		Screen: () => <FixtureShelf read={EMPTY_SHELF} />,
		title: "Kits shelf: nothing on it yet",
	},
	{
		id: "kits-shelf-loading",
		options: SHELF_PAGE,
		Screen: () => <FixtureShelf read={undefined} />,
		title: "Kits shelf: loading",
	},
	{
		id: "your-kits",
		options: { headerShown: true, title: "Your kits" },
		Screen: () => (
			<FixtureYourKits
				numbers={[{ id: "n0", kitId: "k0", kitName: "Exam night" }]}
				remixed={[{ kitName: "First week on campus", times: 1 }]}
				reviewed={[
					{
						id: "n1",
						kind: "delisted_by_report",
						kitId: "k1",
						kitName: "Exam night",
					},
					{
						id: "n2",
						kind: "report_looked_at",
						kitId: "k2",
						kitName: "Slow Sundays",
					},
					{
						id: "n3",
						item: "Skip dinner",
						kind: "item_taken_down",
						kitId: "k3",
						kitName: "Finals week",
						reason: "eating_disorders",
					},
					{
						id: "n4",
						kind: "copy_taken_down",
						kitId: "k4",
						kitName: "All-nighter",
					},
				]}
				state={{
					installed: YOUR_INSTALLED,
					made: YOUR_MADE,
					offer: null,
					phase: "ready",
				}}
			/>
		),
		title:
			"Your kits: one made and remixed by someone, two added, one with an update",
	},
	{
		id: "your-kits-empty",
		options: { headerShown: true, title: "Your kits" },
		Screen: () => (
			<FixtureYourKits
				state={{ installed: [], made: [], offer: MAKE_OFFER, phase: "ready" }}
			/>
		),
		title: "Your kits: none yet, offered to make one",
	},
];
