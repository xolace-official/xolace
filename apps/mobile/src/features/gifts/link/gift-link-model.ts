import { normalizeGiftCode } from "@xolace/backend/shared";
import {
	decodedPart,
	type LinkKind,
	referrerValue,
} from "@/lib/pending-links/pending-link-model";

/**
 * Gift links (#1027): `https://www.xolaceinc.com/gift/<code>`, the site's
 * gift page, which opens the app when it's installed (Universal Links / App
 * Links, `app.config.ts`). The same path on the app's scheme works too.
 */
// Both hosts are associated with the app; the site redirects the bare one.
const SITE_ORIGIN = /^https:\/\/(?:www\.)?xolaceinc\.com(?=[/?#]|$)/i;
const ANY_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const WEB_LINK = /^https?:/i;
const GIFT_PATH = /^\/?gift\/([^/?#]+)\/?(?:[?#].*)?$/;

/** The gift code an incoming link carries, normalized; undefined for any other link. */
export function giftCodeFromLink(path: string): string | undefined {
	// A web link to any other site is never a gift's.
	if (WEB_LINK.test(path) && !SITE_ORIGIN.test(path)) {
		return;
	}
	const rest = SITE_ORIGIN.test(path)
		? path.replace(SITE_ORIGIN, "")
		: path.replace(ANY_SCHEME, "");
	const match = GIFT_PATH.exec(rest);
	return match ? normalizeGiftCode(decodedPart(match[1])) : undefined;
}

/**
 * The gift code in Play's install referrer (Android, #1027): the site's store
 * button passes `referrer=gift_<code>`, so an install from a gift page knows
 * its gift. Undefined for an organic install or any other campaign.
 */
export function giftCodeFromReferrer(
	referrer: string | null | undefined
): string | undefined {
	const code = referrerValue(referrer ?? "", "gift");
	return code === undefined ? undefined : normalizeGiftCode(code);
}

/**
 * Gifts as a pending-link kind: a gift link opens the claim sheet when
 * someone signed in and onboarded can claim (the gift-link host is mounted);
 * otherwise its code waits on the device until they can.
 */
export const GIFT_LINK: LinkKind = {
	fromLink: giftCodeFromLink,
	fromReferrer: giftCodeFromReferrer,
	// Never rename: `src/lib/pending-links/stored-links.ts` reads older devices' codes as "gift".
	name: "gift",
	openPath: (code) => `/gift/${code}`,
};
