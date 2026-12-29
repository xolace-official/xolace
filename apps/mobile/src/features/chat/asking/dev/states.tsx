import type { Id } from "@xolace/backend/dataModel";
import type { DevState } from "@/dev/dev-state";
import { NEEDS_CONNECTION } from "@/lib/connection/use-needs-connection";
import { HOUR_MS, MINUTE_MS } from "@/lib/convex/use-query-now";
import { ASH, NOW } from "../../dev/fixtures";
import {
	type Ask,
	type Directory,
	footerOf,
	offline,
	type Page,
	type Stopped,
} from "../ask-model";
import { pageView } from "../page-model";
import { PrimerProvider, type PrimerScreenData } from "../primer-data";
import { PrimerScreen } from "../primer-screen";
import { RosterProvider, type RosterScreenData } from "../roster-data";
import { hereNow, rosterOf } from "../roster-model";
import { RosterScreen } from "../roster-screen";
import { XolacerProvider, type XolacerScreenData } from "../xolacer-data";
import { XolacerScreen } from "../xolacer-screen";

const noop = () => undefined;
const now = NOW.getTime();
const CARD = { headerShown: true, title: "" };

type Listed = Directory["xolacers"][number];

const listed = (name: string, fields: Partial<Listed> = {}): Listed => ({
	ask: { state: "can" },
	atCapacity: false,
	bio: ASH.bio,
	displayName: name,
	present: false,
	rating: 4.8,
	ratingCount: 12,
	specialties: ["grief", "anxiety"],
	xolacerProfileId: name as Id<"emotional_profiles">,
	xolacerSince: ASH.xolacerSince,
	...fields,
});

const XOLACERS = [
	listed("Ash", { present: true }),
	listed("River", {
		ask: { requestExpiresAt: now + 47 * HOUR_MS, state: "requested" },
		present: true,
	}),
	listed("Wren", {
		ask: { state: "accepted" },
		bio: "Night owl. Around when the house goes quiet and your head doesn't.",
		specialties: ["sleep", "loneliness", "relationships"],
	}),
	listed("Sage", {
		ask: { state: "not_taking" },
		atCapacity: true,
		rating: undefined,
		ratingCount: 0,
	}),
	listed("Juniper", {
		ask: { state: "cooldown", until: now + 11 * HOUR_MS },
		specialties: ["family"],
	}),
	listed("Linden", { ask: { state: "left" }, specialties: ["burnout"] }),
	listed("Rowan", { ask: { state: "expired" }, specialties: ["studies"] }),
];

const roster =
	({
		askAnyone = null,
		connecting = false,
		filter = null,
		xolacers = XOLACERS,
	}: {
		askAnyone?: Stopped | null;
		connecting?: boolean;
		filter?: string | null;
		xolacers?: Listed[];
	} = {}) =>
	() => {
		const directory = { askAnyone, hasPlus: false, xolacers } as Directory;
		return (
			<Roster
				state={{
					connecting,
					phase: "ready",
					...rosterOf({
						directory,
						filter,
						now,
						offline: connecting,
						wereHere: hereNow(directory),
					}),
				}}
			/>
		);
	};

const Roster = ({ state }: Pick<RosterScreenData, "state">) => (
	<RosterProvider
		value={{
			actions: {
				choose: noop,
				close: noop,
				emailSupport: noop,
				open: noop,
				openHelp: noop,
				take: noop,
			},
			state,
		}}
	>
		<RosterScreen />
	</RosterProvider>
);

const Xolacer = ({ state }: Pick<XolacerScreenData, "state">) => (
	<XolacerProvider
		value={{
			actions: {
				ask: noop,
				block: noop,
				close: noop,
				edit: noop,
				emailSupport: noop,
				openChat: noop,
				openHelp: noop,
				report: noop,
				take: noop,
			},
			state,
		}}
	>
		<XolacerScreen />
	</XolacerProvider>
);

const page =
	(
		ask: Ask | null,
		{
			fields,
			minor = false,
			needs,
			sending = false,
		}: {
			fields?: Partial<Page>;
			minor?: boolean;
			needs?: string;
			sending?: boolean;
		} = {}
	) =>
	() => {
		const shown = { ...ASH, ask, ...fields } as Page;
		const footer = footerOf(shown, { minor, now });
		return (
			<Xolacer
				state={{
					footer: needs ? offline(footer) : footer,
					needs,
					phase: "ready",
					sending,
					view: pageView(shown, { now, offline: needs !== undefined }),
				}}
			/>
		);
	};

const primer =
	(state: Partial<PrimerScreenData["state"]> = {}) =>
	() => (
		<PrimerProvider
			value={{
				actions: { close: noop, openHelp: noop, send: noop },
				state: { sending: false, ...state },
			}}
		>
			<PrimerScreen />
		</PrimerProvider>
	);

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "roster",
		options: CARD,
		Screen: roster(),
		title: "The roster, with a card for each answer",
	},
	{
		id: "roster-seeker-limit",
		options: CARD,
		Screen: roster({ askAnyone: { max: 3, state: "seeker_limit" } }),
		title: "Three chats already: nobody can be asked",
	},
	{
		id: "roster-pending-limit",
		options: CARD,
		Screen: roster({ askAnyone: { max: 2, state: "pending_limit" } }),
		title: "Two requests waiting already",
	},
	{
		id: "roster-restricted",
		options: CARD,
		Screen: roster({
			askAnyone: { state: "restricted", until: now + 72 * HOUR_MS },
		}),
		title: "Restricted for three days",
	},
	{
		id: "roster-banned",
		options: CARD,
		Screen: roster({ askAnyone: { state: "banned" } }),
		title: "Banned from chat",
	},
	{
		id: "roster-offline",
		options: CARD,
		Screen: roster({ connecting: true }),
		title: "Xolace can't be reached: no answers that may be old",
	},
	{
		id: "roster-no-match",
		options: CARD,
		Screen: roster({ filter: "addiction" }),
		title: "Nobody for what they chose",
	},
	{
		id: "roster-empty",
		options: CARD,
		Screen: roster({ xolacers: [] }),
		title: "Nobody to ask",
	},
	{
		id: "roster-loading",
		options: CARD,
		Screen: () => <Roster state={{ phase: "loading" }} />,
		title: "The roster loading",
	},
	{
		id: "ask-can",
		options: CARD,
		Screen: page({ state: "can" }),
		title: "Can be asked",
	},
	{
		id: "ask-sending",
		options: CARD,
		Screen: page({ state: "can" }, { sending: true }),
		title: "The request on its way",
	},
	{
		id: "ask-requested",
		options: CARD,
		Screen: page({ requestExpiresAt: now + 47 * HOUR_MS, state: "requested" }),
		title: "Asked an hour ago",
	},
	{
		id: "ask-requested-soon",
		options: CARD,
		Screen: page({
			requestExpiresAt: now + 12 * MINUTE_MS,
			state: "requested",
		}),
		title: "Asked, with 12 minutes left",
	},
	{
		id: "ask-accepted",
		options: CARD,
		Screen: page({ state: "accepted" }),
		title: "They have a chat",
	},
	{
		id: "ask-resting",
		options: CARD,
		Screen: page(
			{ state: "can" },
			{
				fields: {
					conversation: { id: "row", status: "resting" },
					conversationId: "river",
				} as unknown as Partial<Page>,
			}
		),
		title: "Their chat is resting",
	},
	{
		id: "ask-expired",
		options: CARD,
		Screen: page({ state: "expired" }),
		title: "The last request ran out",
	},
	{
		id: "ask-cooldown",
		options: CARD,
		Screen: page({ state: "cooldown", until: now + 11 * HOUR_MS }),
		title: "Declined: a wait until tomorrow morning",
	},
	{
		id: "ask-left",
		options: CARD,
		Screen: page({ state: "left" }),
		title: "The Xolacer ended the chat",
	},
	{
		id: "ask-not-taking",
		options: CARD,
		Screen: page({ state: "not_taking" }),
		title: "Full or paused",
	},
	{
		id: "ask-seeker-limit",
		options: CARD,
		Screen: page({ max: 3, state: "seeker_limit" }),
		title: "Three chats already",
	},
	{
		id: "ask-pending-limit",
		options: CARD,
		Screen: page({ max: 2, state: "pending_limit" }),
		title: "Two requests waiting already",
	},
	{
		id: "ask-restricted",
		options: CARD,
		Screen: page({ state: "restricted", until: now + 72 * HOUR_MS }),
		title: "Restricted for three days",
	},
	{
		id: "ask-banned",
		options: CARD,
		Screen: page({ state: "banned" }),
		title: "Banned from chat",
	},
	{
		id: "ask-minor",
		options: CARD,
		Screen: page({ state: "can" }, { minor: true }),
		title: "Known to be under 18",
	},
	{
		id: "ask-offline",
		options: CARD,
		Screen: page({ state: "can" }, { needs: NEEDS_CONNECTION }),
		title: "Xolace can't be reached",
	},
	{
		id: "page-self",
		options: CARD,
		Screen: page(null, { fields: { isSelf: true } as Partial<Page> }),
		title: "Their own page",
	},
	{
		id: "page-gone",
		options: CARD,
		Screen: () => <Xolacer state={{ phase: "gone" }} />,
		title: "Unpublished, blocked, or never a Xolacer",
	},
	{
		id: "page-loading",
		options: CARD,
		Screen: () => <Xolacer state={{ phase: "loading" }} />,
		title: "A page loading",
	},
	{
		id: "primer",
		options: CARD,
		Screen: primer(),
		title: "What comes before a first ask",
	},
	{
		id: "primer-sending",
		options: CARD,
		Screen: primer({ sending: true }),
		title: "The same with the request on its way",
	},
	{
		id: "primer-offline",
		options: CARD,
		Screen: primer({ needs: NEEDS_CONNECTION }),
		title: "The same while Xolace can't be reached",
	},
];
