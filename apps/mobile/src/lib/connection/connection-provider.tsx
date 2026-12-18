import NetInfo from "@react-native-community/netinfo";
import type { ConvexReactClient } from "convex/react";
import { type ReactNode, useEffect, useState } from "react";
import { AppState } from "react-native";
import {
	type ConnectionModel,
	createConnectionModel,
	internetOf,
} from "./connection-model";
import { ConnectionContext } from "./use-connection";

/**
 * Feeds the app's one connection model from NetInfo, Convex's socket and AppState. Takes the
 * client itself rather than sitting inside the Convex provider, so it stays mounted above Clerk
 * and keeps its timers when Clerk is remounted to retry a failed load. A model is made per mount,
 * so a remount (Strict Mode) starts clean.
 */
export function ConnectionProvider({
	children,
	convex,
}: {
	children: ReactNode;
	convex: ConvexReactClient;
}) {
	const [model, setModel] = useState<ConnectionModel | null>(null);

	// biome-ignore lint/plugin/no-unreasoned-effect: NetInfo, the Convex socket and AppState listeners feeding the connection model.
	useEffect(() => {
		let background = AppState.currentState === "background";
		const next = createConnectionModel({
			foreground: !background,
			// NetInfo hands its listener the current reading as soon as it is added.
			internet: "unknown",
			socketConnected: convex.connectionState().isWebSocketConnected,
		});
		const stopNet = NetInfo.addEventListener((net) =>
			next.send({ internet: internetOf(net), type: "internet" })
		);
		const stopSocket = convex.subscribeToConnectionState((state) =>
			next.send({ connected: state.isWebSocketConnected, type: "socket" })
		);
		// Only a real return from the background restarts the timers: iOS passes through
		// "inactive" for Control Center and the app switcher without leaving.
		const app = AppState.addEventListener("change", (state) => {
			if (state === "background" && !background) {
				background = true;
				next.send({ type: "background" });
			} else if (state === "active" && background) {
				background = false;
				next.send({ type: "foreground" });
				// iOS sends no NetInfo event for a Wi-Fi switch made while the app was away, so
				// read it again (NetInfo's advice). The model ignores an answer that lands after stop.
				NetInfo.fetch()
					.then((net) =>
						next.send({ internet: internetOf(net), type: "internet" })
					)
					.catch(() => undefined);
			}
		});
		setModel(next);
		return () => {
			stopNet();
			stopSocket();
			app.remove();
			next.stop();
		};
	}, [convex]);

	return <ConnectionContext value={model}>{children}</ConnectionContext>;
}
