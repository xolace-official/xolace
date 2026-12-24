import { describe, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { ConvexReactClient } from "convex/react";
import { App, authHookFor } from "./app";

describe("App", () => {
	// Mounts the real provider tree: useConvexAuth throws unless the app is wrapped
	// in ConvexProviderWithAuth, which a test of HomeView alone can't catch.
	test("mounts under the auth provider", async () => {
		// Nothing listens on port 1, so the client never gets an answer.
		const client = new ConvexReactClient("http://127.0.0.1:1", {
			skipConvexDeploymentUrlCheck: true,
		});
		const useAuth = authHookFor(() => Promise.resolve("token"));
		const setup = await testRender(<App client={client} useAuth={useAuth} />, {
			height: 12,
			width: 100,
		});
		try {
			await setup.renderOnce();
		} finally {
			setup.renderer.destroy();
			await client.close();
		}
	});
});
