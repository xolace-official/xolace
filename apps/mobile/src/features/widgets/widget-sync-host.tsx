import { captureException } from "@sentry/react-native";
import { useEffect } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { clearAccountDeviceData } from "@/lib/storage/account-device-data";
import { clearWidget } from "@/lib/widgets/widget-store";
import { useWidgetOpens } from "./use-widget-opens";
import { useWidgetPlaced } from "./use-widget-placed";
import { useWidgetSync } from "./use-widget-sync";

function WidgetSync() {
	useWidgetSync();
	return null;
}

/**
 * Reports opens from a widget (#958) and a placed widget (#959), outside the
 * sync's error boundary.
 */
function WidgetUsage() {
	useWidgetOpens();
	useWidgetPlaced();
	return null;
}

const report = (error: unknown) =>
	captureException(error, { tags: { area: "widgets", op: "sync" } });

/**
 * Keeps the home-screen widget in step with the signed-in user (a root host),
 * and reports each open from a widget (#958) and a placed widget (#959), each
 * of which earns its achievement.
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
			<WidgetUsage />
		</>
	);
}

/**
 * Clears the widget once Clerk has loaded with no session (the root layout).
 * Covers a session Clerk ends on its own (revoked, expired) with no sign-out
 * from the app: while the app runs (signed-in flips to signed out) and while
 * it was closed (it opens signed out, where the sync host never mounts).
 * Without it the widget would keep the last account's headline (and the
 * phone the contacts it picked for kits, `clearAccountDeviceData`). Offline,
 * Clerk never loads, so it waits: nothing says the session is gone yet.
 */
export function useClearWidgetWhileSignedOut(signedOut: boolean) {
	// biome-ignore lint/plugin/no-unreasoned-effect: clears the native widget, and what the last account kept on the phone about other people, while signed out.
	useEffect(() => {
		if (signedOut) {
			clearWidget().catch(() => undefined);
			clearAccountDeviceData().catch(() => undefined);
		}
	}, [signedOut]);
}
