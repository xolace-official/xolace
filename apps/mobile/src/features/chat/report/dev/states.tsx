import type { DevState } from "@/dev/dev-state";
import { NEEDS_CONNECTION } from "@/lib/connection/use-needs-connection";
import { COPY } from "../../copy";
import { REPORT } from "../copy";
import { ReportProvider, type ReportScreenData } from "../report-data";
import {
	askedOf,
	blockBody,
	leftOf,
	notHeldOf,
	type Reported,
	reasonsFor,
} from "../report-model";
import { ReportScreen } from "../report-screen";

const noop = () => undefined;
const CARD = { headerShown: true, title: "" };
type Asking = Extract<ReportScreenData["state"], { phase: "asking" }>;

const sheet = (state: ReportScreenData["state"]) => () => (
	<ReportProvider
		value={{
			actions: {
				block: noop,
				choose: noop,
				close: noop,
				openHelp: noop,
				reportThem: noop,
				send: noop,
				write: noop,
			},
			state,
		}}
	>
		<ReportScreen />
	</ReportProvider>
);

const AMARA: Reported = {
	isXolacer: true,
	name: "Amara",
	place: { ended: false, in: "chat", role: "seeker" },
	sees: "chat",
};
const RIVER: Reported = {
	isXolacer: false,
	name: "River",
	place: { in: "request" },
	sees: "person",
};
const LONG = "It kept coming back to where I live, whatever I said. ".repeat(
	18
);

const asking = (
	who: Reported,
	ofMessage: boolean,
	{ on = false, ...fields }: Partial<Asking> & { on?: boolean } = {}
) =>
	sheet({
		...askedOf(who, ofMessage),
		block: { body: blockBody(who.name, who.place), on },
		canSend: fields.reason !== undefined,
		name: who.name,
		phase: "asking",
		reasons: reasonsFor(who),
		sending: false,
		text: "",
		...fields,
	});

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "report-message",
		options: CARD,
		Screen: asking(AMARA, true),
		title: "Reporting a Xolacer's message, with nothing chosen",
	},
	{
		id: "report-person",
		options: CARD,
		Screen: asking(AMARA, false, { on: true, reason: "outside_role" }),
		title: "Reporting a Xolacer, and blocking them too",
	},
	{
		id: "report-concern",
		options: CARD,
		Screen: asking(RIVER, false, { reason: "safety_concern" }),
		title: "Worried about someone who asked for a chat: where help is",
	},
	{
		id: "report-other",
		options: CARD,
		Screen: asking(AMARA, true, {
			left: leftOf(LONG),
			reason: "something_else",
			text: LONG,
		}),
		title: "Something else, near the end of what fits",
	},
	{
		id: "report-page",
		options: CARD,
		Screen: asking({ ...AMARA, place: { in: "page" }, sees: "page" }, false),
		title: "Reporting a Xolacer from their page",
	},
	{
		id: "report-sending",
		options: CARD,
		Screen: asking(AMARA, true, { reason: "harassment", sending: true }),
		title: "A report on its way",
	},
	{
		id: "report-offline",
		options: CARD,
		Screen: asking(AMARA, true, {
			needs: NEEDS_CONNECTION,
			reason: "harassment",
		}),
		title: "The report sheet without a connection",
	},
	{
		id: "report-sent",
		options: CARD,
		Screen: sheet({ body: REPORT.sent.body, phase: "sent" }),
		title: "Sent: thanks, and what happens next",
	},
	{
		id: "report-sent-concern",
		options: CARD,
		Screen: sheet({ body: REPORT.sent.concern, phase: "sent" }),
		title: "The same after a worry about their safety",
	},
	{
		id: "report-sent-blocked",
		options: CARD,
		Screen: sheet({
			also: COPY.composer.blocked("Amara"),
			body: REPORT.sent.body,
			phase: "sent",
		}),
		title: "Sent, after a try whose answer was lost had blocked them",
	},
	{
		id: "report-not-held",
		options: CARD,
		Screen: sheet({
			...notHeldOf({ name: "Amara" }, true),
			phase: "not held",
		}),
		title: "A message deleted too long ago to report",
	},
	{
		id: "report-not-held-deleted",
		options: CARD,
		Screen: sheet({
			...notHeldOf({ deleted: true, name: "this person" }, true),
			phase: "not held",
		}),
		title: "The same, from someone whose account is deleted",
	},
	{
		id: "report-person-not-held",
		options: CARD,
		Screen: sheet({
			...notHeldOf({ deleted: true, name: "this person" }, false),
			phase: "not held",
		}),
		title: "Someone whose account was deleted too long ago to report",
	},
	{
		id: "report-loading",
		options: CARD,
		Screen: sheet({ phase: "loading" }),
		title: "The report sheet before the server answers",
	},
];
