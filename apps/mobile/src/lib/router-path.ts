import { unwrapDevLaunchURL } from "expo-linking";

const LEADING_SLASHES = /^\/+/;
const QUERY_OR_HASH = /[?#]/;

const LINK = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(.*)$/i;
const WEB = /^https?$/i;

/**
 * The router path a link opens, as expo-router reads it (`extractExpoPathFromURL`): a
 * custom scheme's host is the first segment (`xolace://gift-code` → `/gift-code`), a web
 * link drops its origin, and a hash stays (the router keeps it as the `#` param). A
 * dev-client launch URL opens its target, without the reserved `__expo_*` params. The
 * router treats any string with a scheme as external and hands it to the OS, so a link
 * replayed later (#1140) must go to it as a path.
 */
export function routerPath(raw: string): string {
	if (raw.startsWith("/")) {
		return raw;
	}
	const link = unwrapDevLaunchURL(raw);
	const parts = LINK.exec(link);
	if (!parts) {
		return `/${link}`;
	}
	const [, scheme = "", host = "", path = "", rest = ""] = parts;
	const route = WEB.test(scheme) ? path : `${host}${path}`;
	return `/${route.replace(LEADING_SLASHES, "")}${rest}`;
}

/** A path that only opens the app: the landing, whatever its query. */
export const opensOnlyTheApp = (route: string) =>
	route.split(QUERY_OR_HASH)[0] === "/";
