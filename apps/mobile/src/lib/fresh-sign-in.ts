/**
 * Whether the signed-in app about to open comes from a sign-in that just finished in this
 * launch, rather than a session restored at launch. `runSignIn` notes it once Clerk has the
 * new session; the app lock reads it when the signed-in app mounts and clears it, so someone
 * who just proved who they are meets no lock (#1135 story 35), while a cold start still locks.
 */
let fresh = false;

export function noteFreshSignIn() {
	fresh = true;
}

export const isFreshSignIn = () => fresh;

export function clearFreshSignIn() {
	fresh = false;
}
