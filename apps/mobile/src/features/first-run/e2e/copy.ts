// Test-only screen: agents and the E2E suite read these, never a user.
export const E2E_SIGN_IN = {
	failed: (message: string) => `Test sign-in failed: ${message}`,
	off: "Test sign-in is off in this build.",
	retry: "Try again",
	signedIn: (email: string) => `Signed in as ${email}.`,
	signing: (email: string) => `Signing in as ${email}…`,
} as const;
