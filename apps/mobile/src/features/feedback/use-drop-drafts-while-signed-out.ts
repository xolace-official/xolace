import { useEffect } from "react";
import { dropAllDrafts } from "./feedback-draft";

/**
 * Forgets every held feedback draft once Clerk has loaded with no session (the
 * root layout): a sign-out from the app and a session Clerk ends on its own
 * alike. Offline, Clerk never loads, so the drafts wait.
 */
export function useDropDraftsWhileSignedOut(signedOut: boolean) {
	// biome-ignore lint/plugin/no-unreasoned-effect: drops every held feedback draft (module store) once Clerk reports no session.
	useEffect(() => {
		if (signedOut) {
			dropAllDrafts();
		}
	}, [signedOut]);
}
