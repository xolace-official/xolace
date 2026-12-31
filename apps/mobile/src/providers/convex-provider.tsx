"use client";

import "@/lib/clerk-online-polyfill";

import { ClerkProvider } from "@clerk/expo";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { type ReactNode, useState } from "react";
import { ConnectionProvider } from "@/lib/connection/connection-provider";
import { convex } from "@/lib/convex/client";
import { instrumentedTokenCache } from "@/lib/instrumented-token-cache";
import { AccountBootstrapBoundary } from "./account-bootstrap-boundary";
import { AuthSyncGuard } from "./auth-sync-guard";
import { ClerkLoadRetry } from "./clerk-load-retry";
import { useResilientClerkAuth } from "./use-resilient-clerk-auth";

const clerkKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
if (!clerkKey) {
	throw new Error("EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY is not set: no sign-in.");
}
// Narrowed above; a module-level check doesn't narrow inside the component.
const CLERK_PUBLISHABLE_KEY: string = clerkKey;

export function ConvexClientProvider({ children }: { children: ReactNode }) {
	// Each retry of a failed Clerk load is a fresh ClerkProvider (see ClerkLoadRetry).
	// ConnectionProvider sits above it, so the connection model survives the remount.
	const [clerkRetries, setClerkRetries] = useState(0);
	const retryClerk = () => setClerkRetries((n) => n + 1);
	return (
		<ConnectionProvider convex={convex}>
			<ClerkProvider
				__experimental_disableNativeClientSync
				key={clerkRetries}
				publishableKey={CLERK_PUBLISHABLE_KEY}
				tokenCache={instrumentedTokenCache}
			>
				<ClerkLoadRetry onRetry={retryClerk} retries={clerkRetries} />
				<ConvexProviderWithClerk
					client={convex}
					useAuth={useResilientClerkAuth}
				>
					<AuthSyncGuard />
					<AccountBootstrapBoundary>{children}</AccountBootstrapBoundary>
				</ConvexProviderWithClerk>
			</ClerkProvider>
		</ConnectionProvider>
	);
}
