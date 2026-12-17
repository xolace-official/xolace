import { captureException } from "@sentry/react-native";

export function reportFailure(error: unknown) {
	captureException(error);
}
