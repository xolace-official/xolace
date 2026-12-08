import { useLocalSearchParams } from "expo-router";
import { e2eAccess } from "@/features/first-run/e2e/e2e-access";
import { E2ESignInScreen } from "@/features/first-run/e2e/e2e-sign-in-screen";

// xolace://e2e-sign-in[?email=name+clerk_test@example.com][&reset=1][&onboarded=1].
// Registered only in dev and E2E builds (the root layout's TEST_BUILD), outside the
// gate's groups so it opens from any state: someone already signed in is signed out
// first. `reset=1` starts the account over (needs E2E_ENABLED=1 on the deployment);
// `onboarded=1` finishes intake, so the run lands in the tabs.
export default function E2ESignIn() {
	const { email, onboarded, reset } = useLocalSearchParams<{
		email?: string;
		onboarded?: string;
		reset?: string;
	}>();
	const access = e2eAccess({
		defaultEmail: process.env.EXPO_PUBLIC_E2E_EMAIL,
		dev: __DEV__,
		e2eFlag: process.env.EXPO_PUBLIC_E2E,
		publishableKey: process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY,
		requestedEmail: typeof email === "string" ? email : undefined,
	});
	return (
		<E2ESignInScreen
			access={access}
			options={{ onboarded: onboarded === "1", reset: reset === "1" }}
		/>
	);
}
