import type { AppLockStatus } from "@/features/app-lock/app-lock-types";

/** Where the lock screen is drawn: nowhere, in the app's own tree, or on the window. */
export type CoverLayer = "none" | "in-tree" | "window";

/**
 * Only the cold start's setting read draws in the tree, so the launch cover (held while it
 * reads) stays above it. Every other covered state draws on the window: a read after the
 * launch cover has gone (an account change, a session that ended while locked) must not
 * drop a lock to a layer that sheets and portals draw over.
 */
export function coverLayer(
	status: AppLockStatus,
	launchCoverUp: boolean
): CoverLayer {
	if (status === "off" || status === "unlocked") {
		return "none";
	}
	return status === "loading" && launchCoverUp ? "in-tree" : "window";
}
