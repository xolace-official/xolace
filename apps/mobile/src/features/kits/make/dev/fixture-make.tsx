import { type ReactNode, useState } from "react";
import { NO_SHARE } from "../../dev/fixtures";
import { MakeKitProvider, type MakeKitScreenData } from "../make-data";
import {
	BLANK_KIT,
	type KitDraft,
	kitFromDraft,
	type MakeFrom,
	type MakeKit,
	toggleItem,
	toggleNeed,
} from "../make-model";
import { keepMine, takeSuggestion } from "../wording";
import { DRAFT, NEEDS } from "./fixtures";

const nothing = () => undefined;

/** The maker on a drafted kit: changes stick, and nothing saves or opens. */
export function FixtureMakeKit({
	care: careAtFirst = false,
	children,
	draft = DRAFT,
	from = "tools",
	phase = "making",
	walking = false,
}: {
	care?: boolean;
	children: ReactNode;
	draft?: KitDraft;
	from?: MakeFrom;
	phase?: MakeKitScreenData["state"]["phase"];
	walking?: boolean;
}) {
	const [kit, setKit] = useState<MakeKit>(() =>
		phase === "starting" ? BLANK_KIT : kitFromDraft(draft, from)
	);
	const [care, setCare] = useState(careAtFirst);
	const state = (): MakeKitScreenData["state"] => {
		switch (phase) {
			case "making":
				return { kit, needs: NEEDS, phase, saving: false, walking };
			case "starting":
				return { kit, needs: NEEDS, phase };
			case "saved":
				return { kit, offerShare: true, phase };
			default:
				return { phase };
		}
	};
	return (
		<MakeKitProvider
			value={{
				actions: {
					add: nothing,
					addContent: nothing,
					askForPicks: nothing,
					closeCare: () => setCare(false),
					done: nothing,
					editItem: nothing,
					keepMine: (key) => setKit(keepMine(kit, key)),
					leaveSheet: nothing,
					leaveStep: nothing,
					makePiece: nothing,
					openStep: nothing,
					retry: nothing,
					save: nothing,
					setCover: (coverKey) => setKit({ ...kit, coverKey }),
					setForWhen: (forWhen) => setKit({ ...kit, forWhen }),
					setName: (name) => setKit({ ...kit, name }),
					takeXolaces: (key) => setKit(takeSuggestion(kit, key)),
					toggleItem: (key) => setKit(toggleItem(kit, key) ?? kit),
					toggleNeed: (slug) => setKit(toggleNeed(kit, slug)),
					viewKit: nothing,
					walk: nothing,
					writeItem: nothing,
				},
				care,
				from,
				kitKey: "kit",
				share: NO_SHARE,
				state: state(),
			}}
		>
			{children}
		</MakeKitProvider>
	);
}
