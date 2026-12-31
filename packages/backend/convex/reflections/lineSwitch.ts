/**
 * The one server-side switch for the peer line: the Convex env var `PEER_LINE_ENABLED`,
 * on only as `true`. Off, every "You're not alone" card says what it always has.
 */
export const peerLineEnabled = (): boolean =>
	process.env.PEER_LINE_ENABLED?.trim().toLowerCase() === "true";
