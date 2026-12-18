import { useAuth } from "@clerk/expo";
import { captureException, captureMessage } from "@sentry/react-native";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ErrorBoundary, type FallbackProps } from "react-error-boundary";

import { LaunchHold } from "@/features/launch/launch-hold";
import { clearingWidget } from "@/lib/widgets/widget-store";
import { isBootstrapError } from "./bootstrap-error";
import { attemptsFor, MAX_RETRIES, RETRY_DELAY_MS } from "./bootstrap-retry";

function BootstrapFallback({ error }: FallbackProps) {
	if (!isBootstrapError(error)) {
		throw error;
	}
	return <LaunchHold reason="bootstrap" />;
}

export function AccountBootstrapBoundary({
	children,
}: {
	children: ReactNode;
}) {
	const { signOut, sessionId } = useAuth();
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

	const [budget, setBudget] = useState({ attempt: 0, session: sessionId });
	const attempt = attemptsFor(budget, sessionId);

	// biome-ignore lint/correctness/useExhaustiveDependencies: sessionId is the trigger: a new session drops the old one's pending retry.
	// biome-ignore lint/plugin/no-unreasoned-effect: clears the pending retry timer when the session changes or on unmount.
	useEffect(
		() => () => {
			if (timer.current) {
				clearTimeout(timer.current);
			}
		},
		[sessionId]
	);

	const handleError = (error: unknown) => {
		if (!isBootstrapError(error)) {
			return;
		}
		if (attempt >= MAX_RETRIES) {
			captureMessage("Account bootstrap never settled — signing out", "error");
			clearingWidget(signOut)().catch((err: unknown) => {
				captureException(err);
			});
			return;
		}
		timer.current = setTimeout(
			() => setBudget({ attempt: attempt + 1, session: sessionId }),
			RETRY_DELAY_MS
		);
	};

	return (
		<ErrorBoundary
			FallbackComponent={BootstrapFallback}
			onError={handleError}
			resetKeys={[attempt, sessionId]}
		>
			{children}
		</ErrorBoundary>
	);
}
