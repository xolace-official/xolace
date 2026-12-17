// Who may use the test sign-in (docs/testing/mobile-e2e.md). It signs in a Clerk test
// address (`+clerk_test`) with Clerk's fixed code, so no password or secret ships in the
// bundle. Clerk accepts that code only on a development instance, and this check refuses
// anything else, so a store build can never offer it: production builds also fail the
// build-time guard (release/production-guard.ts) if an E2E variable is set.

/** Clerk's fixed verification code for `+clerk_test` addresses on development instances. */
export const CLERK_TEST_CODE = "424242";

/** The shared test account. Each worktree's own Convex deployment gets its own user row
 * for it, so agents on different deployments don't share state. */
export const DEFAULT_E2E_EMAIL = "agent+clerk_test@example.com";

// Clerk treats an address as a test address when its subaddress is `+clerk_test`.
const TEST_ADDRESS = /^[^\s@+]+\+clerk_test(?:_[^\s@]*)?@[^\s@]+\.[^\s@]+$/i;

export type E2EAccess =
	| { state: "on"; email: string }
	| { state: "off" }
	| { state: "misconfigured"; reason: string };

export interface E2EAccessInput {
	/** `EXPO_PUBLIC_E2E_EMAIL`, the build's default test address. */
	defaultEmail: string | undefined;
	/** `__DEV__`: a local dev client. */
	dev: boolean;
	/** `EXPO_PUBLIC_E2E`: the `e2e` EAS build profile. */
	e2eFlag: string | undefined;
	publishableKey: string | undefined;
	/** An address from the deep link (`?email=`), which wins over the build's default. */
	requestedEmail: string | undefined;
}

export function isTestAddress(email: string): boolean {
	return TEST_ADDRESS.test(email);
}

export function e2eAccess(input: E2EAccessInput): E2EAccess {
	const testBuild = input.dev || input.e2eFlag === "1";
	if (!testBuild) {
		return { state: "off" };
	}
	if (!input.publishableKey?.startsWith("pk_test_")) {
		return {
			reason:
				"Test sign-in needs the Clerk development instance (a pk_test_ key).",
			state: "misconfigured",
		};
	}
	const email = (
		input.requestedEmail ||
		input.defaultEmail ||
		DEFAULT_E2E_EMAIL
	).trim();
	if (!isTestAddress(email)) {
		return {
			reason: `${email} is not a Clerk test address (name+clerk_test@domain).`,
			state: "misconfigured",
		};
	}
	return { email, state: "on" };
}
