import { type ReactNode, useState } from "react";
import { MakeKitProvider, type MakeKitScreenData } from "../make-data";
import {
	type KitDraft,
	kitFromDraft,
	type MakeKit,
	toggleItem,
	toggleNeed,
} from "../make-model";
import { keepMine, takeSuggestion } from "../wording";
import { DRAFT, NEEDS } from "./fixtures";

const nothing = () => undefined;

/** The maker on a drafted kit: changes stick, and nothing saves or opens. */
export function FixtureMakeKit({
	children,
	draft = DRAFT,
	phase = "making",
	walking = false,
}: {
	children: ReactNode;
	draft?: KitDraft;
	phase?: MakeKitScreenData["state"]["phase"];
	walking?: boolean;
}) {
	const [kit, setKit] = useState<MakeKit>(() => kitFromDraft(draft));
	const state = (): MakeKitScreenData["state"] => {
		switch (phase) {
			case "making":
				return { kit, needs: NEEDS, phase, saving: false, walking };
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
					done: nothing,
					editItem: nothing,
					keepMine: (key) => setKit(keepMine(kit, key)),
					leaveSheet: nothing,
					leaveStep: nothing,
					openStep: nothing,
					retry: nothing,
					save: nothing,
					setCover: (coverKey) => setKit({ ...kit, coverKey }),
					setForWhen: (forWhen) => setKit({ ...kit, forWhen }),
					setName: (name) => setKit({ ...kit, name }),
					share: nothing,
					takeXolaces: (key) => setKit(takeSuggestion(kit, key)),
					toggleItem: (key) => setKit(toggleItem(kit, key) ?? kit),
					toggleNeed: (slug) => setKit(toggleNeed(kit, slug)),
					viewKit: nothing,
					walk: nothing,
					writeItem: nothing,
				},
				state: state(),
			}}
		>
			{children}
		</MakeKitProvider>
	);
}
