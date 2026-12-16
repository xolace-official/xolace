import { compareAppVersions } from "@xolace/backend/shared";

/**
 * Whether this app must update before it can be used (required update). Staff
 * set a minimum supported version per store (`appVersion/minimum.ts`); an app
 * below it blocks on launch with "Update to continue".
 *
 * It fails open: no minimum yet (still loading, offline, or none set) or no
 * installed version lets the app in, so a connection problem never locks
 * anyone out. And when the store says its live version is itself below the
 * minimum (set before the release cleared review there), there is nothing to
 * update to, so it lets the app in too. A store it couldn't read doesn't.
 */
export function updateRequired({
	installed,
	minimum,
	store,
}: {
	/** The installed binary's version. */
	installed: string | null;
	/** This platform's minimum: undefined while loading, null when unset. */
	minimum: string | null | undefined;
	/** The version live in the store, null when the lookup failed or is pending. */
	store: string | null;
}): boolean {
	if (!(minimum && installed)) {
		return false;
	}
	if (compareAppVersions(installed, minimum) >= 0) {
		return false;
	}
	return store === null || compareAppVersions(store, minimum) >= 0;
}
export const REQUIRED_UPDATE_HELP_PATH = "/update-help";
