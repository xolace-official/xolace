const TOO_MANY_REQUESTS = 429;

/**
 * Whether Clerk itself said no: the session is over, revoked, or its account gone. Only that, or
 * no token at all, may end a session. Whatever else fails (no connection, Clerk down, a Wi-Fi
 * login page in its place, an error nobody has seen yet) says nothing about it, so it waits: a
 * sign-out deletes what they wrote in chat and hasn't left this phone.
 */
export function isClerkRefusal(error: unknown): boolean {
	const status =
		error instanceof Error && "status" in error ? error.status : undefined;
	return (
		typeof status === "number" &&
		status >= 400 &&
		status < 500 &&
		status !== TOO_MANY_REQUESTS
	);
}
