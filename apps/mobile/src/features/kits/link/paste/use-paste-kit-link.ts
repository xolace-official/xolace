import { useEffect, useState } from "react";
import { announce } from "@/lib/announce";
import { linkPromptDue, noteLinkAsked } from "@/lib/pending-links/link-prompts";
import { keepLink } from "@/lib/pending-links/pending-links";
import { KIT_PASTE } from "../../copy";
import { KIT_LINK, kitFromPaste } from "../kit-link-model";
import { mayOfferPaste, useAsksForKitLink } from "./use-kit-paste-prompt";

/**
 * Pasting a kit's link after an App Store install, which carries nothing over
 * (#1187). Offered once per install, while its prompt is due, by whichever sheet
 * first shows the button: a link to that sheet doesn't offer it. The app never looks at the clipboard:
 * it only gets what someone hands it with the system's Paste button. The link
 * is kept as any other that waits, so the kit's page opens and nothing is added.
 *
 * `offered` is undefined until it's known.
 */
export function usePasteKitLink(onKept: () => void) {
	// As this sheet opened: the button stays while it's up, and no other shows it.
	const [mayOffer] = useState(() => mayOfferPaste() && linkPromptDue(KIT_LINK));
	const asks = useAsksForKitLink(mayOffer);
	const offered = mayOffer ? asks : false;
	const [refused, setRefused] = useState(false);

	// biome-ignore lint/plugin/no-unreasoned-effect: notes on the device that the button was shown, so it never is again.
	useEffect(() => {
		if (offered) {
			noteLinkAsked(KIT_LINK);
		}
	}, [offered]);

	const paste = (text: string) => {
		const id = kitFromPaste(text);
		setRefused(id === undefined);
		if (id === undefined) {
			announce(KIT_PASTE.notALink);
		} else {
			keepLink(KIT_LINK, id, "paste");
			onKept();
		}
	};

	return { offered, paste, refused };
}
