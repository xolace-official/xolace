import * as Sentry from "@sentry/react-native";
import { useEffect } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { clearWidget } from "@/lib/widgets/widget-store";
import { useWidgetSync } from "./use-widget-sync";

function WidgetSync() {
	useWidgetSync();
	return null;
}

const report = (error: unknown) =>
	Sentry.captureException(error, { tags: { area: "widgets", op: "sync" } });

/**
 * Keeps the home-screen widget in step with the signed-in user (a root host).
 * A failing snapshot query stops the syncing, never the app: the widget keeps
 * what it last drew until the next launch. Leaving the signed-in tree clears
 * it, which covers a session Clerk ends without a sign-out from the app while
 * it runs; `useClearWidgetWhileSignedOut` covers one that ended while it didn't.
 */
export function WidgetSyncHost() {
	useEffect(
		() => () => {
			clearWidget().catch(() => undefined);
		},
		[]
	);
	return (
		<ErrorBoundary fallback={null} onError={report}>
			<WidgetSync />
		</ErrorBoundary>
	);
}

/**
 * Clears the widget once Clerk has loaded with no session (the root layout).
 * A session revoked or expired while the app was closed opens it signed out,
 * where this host never mounts and no sign-out runs, so without this the
 * widget would keep the last account's headline. Offline, Clerk never
 * loads, so it waits: nothing says the session is gone yet.
 */
export function useClearWidgetWhileSignedOut(signedOut: boolean) {
	useEffect(() => {
		if (signedOut) {
			clearWidget().catch(() => undefined);
		}
	}, [signedOut]);
}
