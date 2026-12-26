import { api } from "@xolace/backend/api";
import { useConvex, useMutation, useQuery } from "convex/react";
import { router } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useRef, useState } from "react";
import { Linking } from "react-native";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import {
	PRIVACY_COPY as C,
	type Retention,
} from "@/features/settings/privacy/copy";
import type {
	AppLockSwitch,
	Privacy,
	ReadReceiptsSwitch,
} from "@/features/settings/privacy/privacy-data";
import {
	askAfterCount,
	memoryOn,
	type PastRetention,
	retentionPick,
} from "@/features/settings/privacy/privacy-model";
import { saveFailed } from "@/features/settings/use-save-failed";
import type { ComposedSwitch } from "@/lib/convex/use-push-switch";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { trackKitSuggestionsSwitched } from "@/lib/kit-analytics";
import { usePreferenceMutation } from "@/lib/use-preference-mutation";

export function usePrivacy(
	letters: ComposedSwitch,
	appLock: AppLockSwitch,
	readReceipts: ReadReceiptsSwitch
): Privacy {
	const preferences = useQuery(api.preferences.get);
	// Answers with kits switched off too: their kits stay with memory off then as well.
	const holdsKits = useQuery(api.kits.mine.holdsAny);
	const guessesToCheck = useStableQuery(api.memory.remember.waiting, {
		now: useQueryNow(HOUR_MS),
	});
	const updatePreferences = usePreferenceMutation();
	const applyRetentionNow = useMutation(
		api.privacy.retention.applyRetentionNow
	);
	const convex = useConvex();
	const posthog = usePostHog();
	const { status: plan } = usePlusEntitlement();
	const [pending, setPending] = useState<Retention | null>(null);
	const [past, setPast] = useState<PastRetention | null>(null);
	const [applying, setApplying] = useState(false);
	const [policyOpen, setPolicyOpen] = useState(false);
	const asked = useRef(0);

	const retention: Retention =
		preferences?.dataRetentionPreference ?? "indefinite";

	const clearPending = () => {
		asked.current += 1;
		setPending(null);
		setPast(null);
	};

	const save = (to: Retention) => {
		updatePreferences({ dataRetentionPreference: to }).catch(saveFailed);
	};

	const count = async (to: Retention) => {
		asked.current += 1;
		const ask = asked.current;
		setPending(to);
		setPast(null);
		try {
			const result = await convex.action(
				api.privacy.retention.previewRetention,
				{ retention: to }
			);
			if (asked.current !== ask) {
				return;
			}
			if (askAfterCount(result)) {
				setPast(result);
				return;
			}
			save(to);
			setPending(null);
		} catch {
			if (asked.current === ask) {
				setPending(null);
				saveFailed();
			}
		}
	};

	return {
		actions: {
			cancelRetention: clearPending,
			closePolicy: () => setPolicyOpen(false),
			confirmRetention: () => {
				if (!pending || applying) {
					return;
				}
				setApplying(true);
				applyRetentionNow({ preference: pending })
					.catch(saveFailed)
					.finally(() => {
						setApplying(false);
						clearPending();
					});
			},
			openCopy: () => {
				Linking.openURL(C.copyUrl).catch(() => undefined);
			},
			openDelete: (kind) => {
				router.push({ params: { kind }, pathname: "/settings/delete" });
			},
			openPolicy: () => setPolicyOpen(true),
			openRemember: () => router.push("/remember"),
			pickAppLockTimeout: appLock.pickTimeout,
			pickRetention: (to) => {
				if (preferences === undefined || applying) {
					return;
				}
				const pick = retentionPick(retention, to);
				if (pick === "count") {
					count(to).catch(() => undefined);
					return;
				}
				clearPending();
				if (pick === "save") {
					save(to);
				}
			},
			setAppLock: appLock.set,
			setMemory: (on) => {
				updatePreferences({ personalMemoryEnabled: on }).catch(saveFailed);
			},
			setReadReceipts: (on) => readReceipts?.set(on),
			setReceiveLetters: (on) => letters?.set(on),
			setShare: (on) => {
				updatePreferences({ contributeByDefault: on }).catch(saveFailed);
			},
			setSuggestFromKits: (on) => {
				updatePreferences({ suggestFromKits: on })
					.then(() =>
						trackKitSuggestionsSwitched(posthog, { on, plan, scope: "all" })
					)
					.catch(saveFailed);
			},
		},
		state: {
			appLock: {
				available: appLock.available,
				on: appLock.on,
				timeout: appLock.timeout,
			},
			applying,
			guessesToCheck,
			holdsKits: holdsKits === true,
			loading: preferences === undefined,
			memory: memoryOn(preferences?.personalMemoryEnabled),
			past,
			pending,
			policyOpen,
			readReceipts: readReceipts && {
				disabled: readReceipts.disabled,
				needs: readReceipts.needs,
				on: readReceipts.on,
			},
			receiveLetters: letters ? letters.on : null,
			retention,
			share: preferences?.contributeByDefault ?? false,
			suggest: preferences?.suggestFromKits !== false,
		},
	};
}
