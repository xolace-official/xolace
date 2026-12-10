import { useEffect } from "react";
import { dropAllDrafts } from "./feedback-draft";

/**
 * Forgets every held feedback draft once Clerk has loaded with no session (the
 * root layout): a sign-out from the app and a session Clerk ends on its own
 * alike. Offline, Clerk never loads, so the drafts wait.
 */
export function useDropDraftsWhileSignedOut(signedOut: boolean) {
	useEffect(() => {
		if (signedOut) {
			dropAllDrafts();
		}
	}, [signedOut]);
}
