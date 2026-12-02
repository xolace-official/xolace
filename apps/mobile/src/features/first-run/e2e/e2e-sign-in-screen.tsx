import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { ReturnTo } from "@/lib/return-to";
import { E2E_SIGN_IN } from "./copy";
import type { E2EAccess } from "./e2e-access";
import { type E2ESignInOptions, useE2ESignIn } from "./use-e2e-sign-in";

// The test sign-in (xolace://e2e-sign-in), for agents and the E2E suite. Plain on
// purpose: tests read its testIDs, nobody else sees it. A misconfigured build shows
// `e2e-config-error`, which a test treats as a harness failure, not an app bug.

function Frame({ children }: { children: React.ReactNode }) {
	return (
		<View
			className="flex-1 justify-center gap-4 bg-background px-gutter"
			testID="e2e-sign-in-screen"
		>
			{children}
		</View>
	);
}

function Signing({
	email,
	options,
}: {
	email: string;
	options: E2ESignInOptions;
}) {
	const { state, retry } = useE2ESignIn(email, options);
	if (state.phase === "failed") {
		return (
			<Frame>
				<AppText testID="e2e-sign-in-error" variant="body">
					{E2E_SIGN_IN.failed(state.message)}
				</AppText>
				<PressScale
					accessibilityRole="button"
					className="self-start rounded-row bg-surface px-4 py-3"
					onPress={retry}
					testID="e2e-sign-in-retry"
				>
					<AppText variant="callout" weight="semibold">
						{E2E_SIGN_IN.retry}
					</AppText>
				</PressScale>
			</Frame>
		);
	}
	return (
		<Frame>
			{/* Hand back to "/": the gate's open group (intake or the tabs) shows. */}
			{state.phase === "signed-in" ? <ReturnTo href="/" /> : null}
			<AppText testID="e2e-sign-in-status" variant="body">
				{state.phase === "signed-in"
					? E2E_SIGN_IN.signedIn(email)
					: E2E_SIGN_IN.signing(email)}
			</AppText>
		</Frame>
	);
}

export function E2ESignInScreen({
	access,
	options,
}: {
	access: E2EAccess;
	options: E2ESignInOptions;
}) {
	if (access.state === "on") {
		return <Signing email={access.email} options={options} />;
	}
	return (
		<Frame>
			<AppText testID="e2e-config-error" variant="body">
				{access.state === "misconfigured" ? access.reason : E2E_SIGN_IN.off}
			</AppText>
		</Frame>
	);
}
