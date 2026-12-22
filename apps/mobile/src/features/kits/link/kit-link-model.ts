import { APP_SCHEME } from "@/lib/app-scheme";
import {
	decodedPart,
	type LinkKind,
	type LinkOrigin,
	referrerValue,
} from "@/lib/pending-links/pending-link-model";
import { routerPath } from "@/lib/router-path";

/**
 * Kit links (#1240): `https://app.xolaceinc.com/kit/<id>`, which the web app
 * serves and this app claims with #1241. The same path on the app's scheme
 * works too. The id is all a link says: no kit, need or maker.
 */
const KIT_ORIGIN = /^https:\/\/app\.xolaceinc\.com(?=[/?#]|$)/i;
const APP_ORIGIN = new RegExp(`^${APP_SCHEME}://`, "i");
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const KIT_PATH = /^\/?kit\/([^/?#]+)\/?(?:[?#].*)?$/;
/** As the server mints them (`kits/links.ts`), with room to grow. */
const SHARE_ID = /^[a-z0-9]{20,64}$/;

/** Any link in a text, up to the next space. */
const LINKS = /[a-z][a-z0-9+.-]{0,30}:\/\/\S+/gi;
/** What a sentence leaves on a link's end: "…/kit/<id>)." */
const AFTER_LINK = /[^a-z0-9/]+$/i;

const shareId = (raw: string | undefined): string | undefined => {
	const id = decodedPart(raw ?? "").toLowerCase();
	return SHARE_ID.test(id) ? id : undefined;
};

export function kitFromLink(path: string): string | undefined {
	const rest = path.replace(KIT_ORIGIN, "").replace(APP_ORIGIN, "");
	// Any other site's or app's link is never a kit's.
	return HAS_SCHEME.test(rest) ? undefined : shareId(KIT_PATH.exec(rest)?.[1]);
}

/** The kit page's store button passes `referrer=kit_<id>` through Play (#1241). */
export const kitFromReferrer = (referrer: string): string | undefined =>
	shareId(referrerValue(referrer, "kit"));

/** The kit link in what someone pasted, which may have words around it. */
export const kitFromPaste = (text: string): string | undefined =>
	text
		.match(LINKS)
		?.map((link) => kitFromLink(link.replace(AFTER_LINK, "")))
		.find((id) => id !== undefined);

/** Kits as a pending-link kind: a link waits until someone can open it. */
export const KIT_LINK: LinkKind = {
	fromLink: kitFromLink,
	fromReferrer: kitFromReferrer,
	name: "kit",
	openPath: (id) => `/kit/${id}`,
};

/** Where a kept link goes; at `KIT_LINK.openPath`, which the opener watches for. */
export const kitLinkHref = (id: string, origin: LinkOrigin) => ({
	params: { origin, shareId: id },
	pathname: "/kit/[shareId]" as const,
});

/** How a link reached the app, as the kit's page passes it on to an Add. */
export type KitLinkOrigin = Exclude<LinkOrigin, "typed">;

/** From the route's `origin`; a link that opened straight away carries none. */
export const kitLinkOrigin = (param: string | undefined): KitLinkOrigin =>
	param === "referrer" || param === "paste" ? param : "link";

const ASKS = /^\/kits\/link\/?(?:[?#]|$)/;

/**
 * "Got a kit link?", which only the app opens, once after a sign-in (#1242). A
 * link to it opens nothing: the sheet would come up blank and close again.
 */
export const opensKitPrompt = (path: string): boolean =>
	ASKS.test(routerPath(path));
