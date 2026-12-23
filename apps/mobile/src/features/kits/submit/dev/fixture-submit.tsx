import { KIT_CAMPUSES } from "@xolace/backend/shared";
import { useState } from "react";
import { knownKind } from "@/components/support-kit/support-kit-model";
import { TEAM_KIT } from "../../dev/fixtures";
import type { MakeKit } from "../../make/make-model";
import { rewrite, shelfKit, takeXolaces, type Wording } from "../shelf-words";
import { SubmitProvider, type SubmitState } from "../submit-data";
import { type Blocked, whatsLeft } from "../submit-model";
import { SubmitScreen } from "../submit-screen";

const KIT: MakeKit = {
	coverKey: "ember",
	draftedForWhen: TEAM_KIT.forWhen,
	forWhen: TEAM_KIT.forWhen,
	from: "edit",
	items: TEAM_KIT.items.map(({ itemKey, ...item }, i) => ({
		...item,
		draftedBy: "maker",
		from: "kit",
		itemKey,
		key: itemKey,
		kind: knownKind(item.kind),
		picked: true,
		...(i === 3
			? { name: "Text Kofi", steps: ["Tell Kofi where you're at"] }
			: {}),
	})),
	name: "Kofi's exam kit",
	needs: [],
	wordsChecked: false,
};

export const FLAGGED: Wording = {
	items: [
		{ itemKey: "i3", suggestion: { flags: [], says: [] } },
		{
			itemKey: "i4",
			suggestion: {
				flags: ["names_person"],
				name: "Text someone who gets it",
				says: ["Kofi"],
				steps: ["Tell them where you're at"],
			},
		},
	],
	name: { xolaces: "The exam night kit" },
};

/** Shelf consent on a fixed kit: changing and agreeing work, sending does nothing. */
export function FixtureSubmit({
	blocked,
	canAppeal,
	care = false,
	creditHelps,
	looking = false,
	makerType = "user",
	wording,
}: {
	blocked?: Blocked;
	canAppeal?: boolean;
	care?: boolean;
	creditHelps?: boolean;
	looking?: boolean;
	makerType?: "user" | "xolacer";
	wording?: Wording;
}) {
	const [shelf, setShelf] = useState(() => shelfKit(KIT, wording));
	const [firstName, setFirstName] = useState("Efua");
	const [campus, setCampus] = useState<string | null>("KNUST");
	const [consents, setConsents] = useState({
		everyone: false,
		health: false,
		licence: false,
	});
	const state: SubmitState = blocked
		? { canAppeal, creditHelps, phase: "blocked", why: blocked }
		: {
				campus,
				consents,
				firstName,
				left: whatsLeft({ consents, firstName, looking, shelf }),
				phase: "ready",
				sending: false,
				shelf,
				start: {
					campuses: [...KIT_CAMPUSES],
					hasPiece: true,
					makerType,
					needs: TEAM_KIT.needs,
					versionId: "version_1" as never,
				},
				unread: false,
			};
	return (
		<SubmitProvider
			value={{
				actions: {
					addBirthDate: () => undefined,
					appeal: () => undefined,
					changeCredit: () => undefined,
					closeCare: () => undefined,
					editKit: () => undefined,
					retry: () => undefined,
					rewrite: (key, words) => setShelf(rewrite(shelf, key, words)),
					send: () => undefined,
					setCampus,
					setFirstName,
					takeXolaces: (key) => setShelf(takeXolaces(shelf, key)),
					toggleConsent: (one) =>
						setConsents({ ...consents, [one]: !consents[one] }),
				},
				care,
				state,
			}}
		>
			<SubmitScreen />
		</SubmitProvider>
	);
}
