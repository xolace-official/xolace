import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useAction } from "convex/react";
import { useEffect, useRef, useState } from "react";
import {
	BLANK_KIT,
	kitFromDraft,
	type MadeFrom,
	type MakeKit,
} from "./make-model";

export type DraftPhase =
	| "starting"
	| "drafting"
	| "failed"
	| "closed"
	| "too_few"
	| "making";

/** How they came to the maker: the way in, the kit they're remixing, and whether Xolace offered it. */
export interface MakeWay {
	from: MadeFrom;
	prompted: boolean;
	remixOfKitId?: string;
}

/**
 * The kit being made, from Xolace's draft: asked for once as the maker opens,
 * or, from scratch, once they've said when it's for (`ask`, which also tries
 * again after a failure).
 */
export function useDraft({ from, remixOfKitId }: MakeWay) {
	const draft = useAction(api.ai.kits.draft);
	const scratch = from === "scratch";
	const [phase, setPhase] = useState<DraftPhase>(
		scratch ? "starting" : "drafting"
	);
	const [kit, setKit] = useState<MakeKit | null>(scratch ? BLANK_KIT : null);
	const [care, setCare] = useState(false);
	const asked = useRef<boolean>(false);

	const ask = async () => {
		// From scratch, their own line and needs are what Xolace picks for.
		const said = scratch
			? { forWhen: kit?.forWhen, needs: kit?.needs }
			: undefined;
		setPhase("drafting");
		try {
			const result = await draft({
				...said,
				from,
				now: Date.now(),
				remixOfKitId,
			});
			if (result.ok) {
				setKit(kitFromDraft(result, from));
				setPhase("making");
			} else if (result.code === "crisis") {
				// Only from scratch: back to the line they wrote, the care sheet over it.
				setPhase("starting");
				setCare(true);
			} else {
				setPhase(result.code);
			}
		} catch (error) {
			captureException(error);
			setPhase("failed");
		}
	};

	// biome-ignore lint/plugin/no-unreasoned-effect: asks for the draft once, when the screen opens (from scratch, they say when it's for first); an action has no subscription to read it from.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `asked` keeps it to one call, whatever changes.
	useEffect(() => {
		if (!(scratch || asked.current)) {
			asked.current = true;
			ask();
		}
	}, []);

	return { ask, care, kit, phase, setCare, setKit };
}
