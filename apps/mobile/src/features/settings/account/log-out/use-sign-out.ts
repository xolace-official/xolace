import { useClerk } from "@clerk/expo";
import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { usePostHog } from "posthog-react-native";
import { toast } from "@/components/shared/toast";
import { ACCOUNT_COPY as C } from "@/features/settings/account/copy";
import { CHAT_V1 } from "@/lib/chat-v1";
import { isClerkRefusal } from "@/lib/clerk-refusal";
import {
	earlierToken,
	registeredToken,
	unregisterPhone,
} from "@/lib/push-registration";
import { getGrantedPushToken } from "@/lib/push-token";
import { clearingWidget } from "@/lib/widgets/widget-store";

const PUSH_DETACH_TIMEOUT_MS = 2500;

/**
 * Takes this phone back from whatever it is registered under. With Chat v1 its push code can open
 * their chats by that, so also where they have turned notifications off in the phone's settings:
 * by what this run registered, or else by what an earlier one did and by the token it has now,
 * whichever of the two the server still knows. Neither waits for the other.
 */
async function takeBack(remove: (pushToken: string) => Promise<void>) {
	const now = CHAT_V1 && registeredToken();
	if (now) {
		await remove(now);
		return;
	}
	const earlier = CHAT_V1 ? earlierToken() : undefined;
	const removeGranted = async () => {
		const granted = await getGrantedPushToken();
		if (granted && granted !== earlier) {
			await remove(granted);
		}
	};
	await Promise.allSettled([earlier && remove(earlier), removeGranted()]);
}

/** Signs out for good, and says so if it can't be done at once. Rejects if Clerk refuses. */
export function useSignOut() {
	const clerk = useClerk();
	const removeToken = useMutation(api.notifications.removeToken);
	const posthog = usePostHog();
	return async () => {
		posthog.capture("user_signed_out");
		posthog.reset();
		// Detach this installation before auth goes. Awaited: fire-and-forget lost the race and
		// the mutation died unauthenticated. Bounded: sign-out must never hang on it.
		await Promise.race([
			takeBack((token) => unregisterPhone(removeToken, token)).catch(
				() => undefined
			),
			new Promise((resolve) => setTimeout(resolve, PUSH_DETACH_TIMEOUT_MS)),
		]);
		let saidSo = false;
		await clearingWidget(async () => {
			try {
				await clerk.signOut();
			} catch (error) {
				if (!(saidSo || isClerkRefusal(error))) {
					saidSo = true;
					toast(C.logOutWaits.title, {
						description: C.logOutWaits.description,
					});
				}
				throw error;
			}
		})();
	};
}
