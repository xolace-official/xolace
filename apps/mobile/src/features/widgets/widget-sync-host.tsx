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
 * it, which covers a session Clerk ends without a sign-out from the app.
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
