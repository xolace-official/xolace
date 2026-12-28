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
				open: noop,
				openHelp: noop,
				seeChats: noop,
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
				close: noop,
				edit: noop,
				findOthers: noop,
				openChat: noop,
				openHelp: noop,
				seeChats: noop,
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

const shows = (
	id: string,
	title: string,
	Screen: DevState["Screen"]
): DevState => ({ id, options: CARD, Screen, title });

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	shows("roster", "The roster, with a card for each answer", roster()),
	shows(
		"roster-seeker-limit",
		"Three chats already: nobody can be asked",
		roster({ askAnyone: { max: 3, state: "seeker_limit" } })
	),
	shows(
		"roster-pending-limit",
		"Two requests waiting already",
		roster({ askAnyone: { max: 2, state: "pending_limit" } })
	),
	shows(
		"roster-restricted",
		"Restricted for three days",
		roster({ askAnyone: { state: "restricted", until: now + 72 * HOUR_MS } })
	),
	shows(
		"roster-banned",
		"Banned from chat",
		roster({ askAnyone: { state: "banned" } })
	),
	shows(
		"roster-offline",
		"Xolace can't be reached: no answers that may be old",
		roster({ connecting: true })
	),
	shows(
		"roster-no-match",
		"Nobody for what they chose",
		roster({ filter: "addiction" })
	),
	shows("roster-empty", "Nobody to ask", roster({ xolacers: [] })),
	shows("roster-loading", "The roster loading", () => (
		<Roster state={{ phase: "loading" }} />
	)),
	shows("ask-can", "Can be asked", page({ state: "can" })),
	shows(
		"ask-sending",
		"The request on its way",
		page({ state: "can" }, { sending: true })
	),
	shows(
		"ask-requested",
		"Asked an hour ago",
		page({ requestExpiresAt: now + 47 * HOUR_MS, state: "requested" })
	),
	shows(
		"ask-requested-soon",
		"Asked, with 12 minutes left",
		page({ requestExpiresAt: now + 12 * MINUTE_MS, state: "requested" })
	),
	shows("ask-accepted", "They have a chat", page({ state: "accepted" })),
	shows(
		"ask-resting",
		"Their chat is resting",
		page(
			{ state: "can" },
			{
				fields: {
					conversation: { id: "row", status: "resting" },
					conversationId: "river",
				} as unknown as Partial<Page>,
			}
		)
	),
	shows("ask-expired", "The last request ran out", page({ state: "expired" })),
	shows(
		"ask-cooldown",
		"Declined: a wait until tomorrow morning",
		page({ state: "cooldown", until: now + 11 * HOUR_MS })
	),
	shows("ask-left", "The Xolacer ended the chat", page({ state: "left" })),
	shows("ask-not-taking", "Full or paused", page({ state: "not_taking" })),
	shows(
		"ask-seeker-limit",
		"Three chats already",
		page({ max: 3, state: "seeker_limit" })
	),
	shows(
		"ask-pending-limit",
		"Two requests waiting already",
		page({ max: 2, state: "pending_limit" })
	),
	shows(
		"ask-restricted",
		"Restricted for three days",
		page({ state: "restricted", until: now + 72 * HOUR_MS })
	),
	shows("ask-banned", "Banned from chat", page({ state: "banned" })),
	shows(
		"ask-minor",
		"Known to be under 18",
		page({ state: "can" }, { minor: true })
	),
	shows(
		"ask-offline",
		"Xolace can't be reached",
		page({ state: "can" }, { needs: NEEDS_CONNECTION })
	),
	shows(
		"page-self",
		"Their own page",
		page(null, { fields: { isSelf: true } as Partial<Page> })
	),
	shows("page-gone", "Unpublished, blocked, or never a Xolacer", () => (
		<Xolacer state={{ phase: "gone" }} />
	)),
	shows("page-loading", "A page loading", () => (
		<Xolacer state={{ phase: "loading" }} />
	)),
	shows("primer", "What comes before a first ask", primer()),
	shows(
		"primer-sending",
		"The same with the request on its way",
		primer({ sending: true })
	),
	shows(
		"primer-offline",
		"The same while Xolace can't be reached",
		primer({ needs: NEEDS_CONNECTION })
	),
];
