import * as Sentry from "@sentry/react-native";
import { useEffect } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { clearWidget } from "@/lib/widgets/widget-store";
import { useWidgetOpens } from "./use-widget-opens";
import { useWidgetSync } from "./use-widget-sync";

function WidgetSync() {
	useWidgetSync();
	return null;
}

/** Reports opens from a widget (#958), outside the sync's error boundary. */
function WidgetOpens() {
	useWidgetOpens();
	return null;
}

const report = (error: unknown) =>
	Sentry.captureException(error, { tags: { area: "widgets", op: "sync" } });

/**
 * Keeps the home-screen widget in step with the signed-in user (a root host),
 * and reports each open from a widget, which earns its achievement (#958).
 * A failing snapshot query stops the syncing, never the app: the widget keeps
 * what it last drew until the next launch. Unmounting draws nothing: Android
 * unmounts the whole tree when it recreates the activity (a font-size change,
 * backing out of the app) while the user is still signed in. Signing out goes
 * through `clearingWidget`, and a session Clerk ends on its own goes through
 * `useClearWidgetWhileSignedOut`.
 */
export function WidgetSyncHost() {
	return (
		<>
			<ErrorBoundary fallback={null} onError={report}>
				<WidgetSync />
			</ErrorBoundary>
			<WidgetOpens />
		</>
	);
}

/**
 * Clears the widget once Clerk has loaded with no session (the root layout).
 * Covers a session Clerk ends on its own (revoked, expired) with no sign-out
 * from the app: while the app runs (signed-in flips to signed out) and while
 * it was closed (it opens signed out, where the sync host never mounts).
 * Without it the widget would keep the last account's headline. Offline,
 * Clerk never loads, so it waits: nothing says the session is gone yet.
 */
export function useClearWidgetWhileSignedOut(signedOut: boolean) {
	useEffect(() => {
		if (signedOut) {
			clearWidget().catch(() => undefined);
		}
	}, [signedOut]);
}
