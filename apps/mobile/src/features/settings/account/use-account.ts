import { useUser } from "@clerk/expo";
import { api } from "@xolace/backend/api";
import { COMPANION_FALLBACK_NAME } from "@xolace/backend/shared";
import { useMutation, useQuery } from "convex/react";
import { router } from "expo-router";
import { useState } from "react";
import { toast } from "@/components/shared/toast";
import { useRevenueCat } from "@/features/purchases/revenuecat-context";
import { openStoreSubscriptions } from "@/features/purchases/store-subscriptions";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import type { Account } from "@/features/settings/account/account-data";
import {
	errorText,
	nameError,
	type OnlyHere,
	signInOf,
	spaceShown,
	spaceUnchanged,
} from "@/features/settings/account/account-model";
import {
	ACCOUNT_COPY as C,
	type NameKind,
} from "@/features/settings/account/copy";
import { useSignOut } from "@/features/settings/account/log-out/use-sign-out";
import { saveFailed } from "@/features/settings/use-save-failed";
import { useNeedsConnection } from "@/lib/connection/use-needs-connection";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { usePreferenceMutation } from "@/lib/use-preference-mutation";
import { useSingleFlight } from "@/lib/use-single-flight";

export function useAccount(onlyHere: OnlyHere): Account {
	const { user } = useUser();
	const preferences = useQuery(api.preferences.get);
	const summary = useStableQuery(api.profile.getSummary, {
		now: useQueryNow(HOUR_MS),
	});
	const updatePreferences = usePreferenceMutation();
	const updateDisplayName = useMutation(api.profile.updateDisplayName);
	const { status: plusStatus } = usePlusEntitlement();
	const { customerInfo, restorePurchases } = useRevenueCat();
	const signOut = useSignOut();
	const logOutNeeds = useNeedsConnection();

	const [editing, setEditing] = useState<{
		kind: NameKind;
		draft: string;
	} | null>(null);
	const [serverError, setServerError] = useState<string | null>(null);
	const [logOutOpen, setLogOutOpen] = useState(false);
	// Closed for good, so it doesn't open by itself once Xolace can be reached.
	if (logOutOpen && logOutNeeds) {
		setLogOutOpen(false);
	}
	const saving = useSingleFlight();
	const loggingOut = useSingleFlight();
	const restoring = useSingleFlight();

	const name = summary?.displayName;
	const space =
		preferences === undefined ? undefined : (preferences.spaceName ?? null);

	const close = () => {
		setEditing(null);
		setServerError(null);
	};

	const saveName = (trimmed: string) =>
		saving.run(async () => {
			try {
				await updateDisplayName({ displayName: trimmed });
				close();
			} catch (error) {
				setServerError(errorText(error));
			}
		});

	const logOut = () =>
		loggingOut.run(async () => {
			try {
				await signOut();
				toast(C.signedOut);
			} catch {
				toast(C.logOutFailed.title, {
					description: C.logOutFailed.description,
					variant: "danger",
				});
			}
			setLogOutOpen(false);
		});

	return {
		actions: {
			askLogOut: () => setLogOutOpen(true),
			cancelEdit: close,
			closeLogOut: () => setLogOutOpen(false),
			edit: (kind) => {
				const shownSpace =
					space === undefined
						? undefined
						: spaceShown(space, COMPANION_FALLBACK_NAME);
				const current = kind === "name" ? name : shownSpace;
				if (current !== undefined) {
					setServerError(null);
					setEditing({ draft: current, kind });
				}
			},
			logOut: () => {
				if (!logOutNeeds) {
					logOut().catch(() => undefined);
				}
			},
			manageSubscription: () => {
				openStoreSubscriptions(customerInfo?.managementURL ?? null);
			},
			openPrivacy: () => router.push("/settings/data"),
			resetSpace: () => {
				close();
				updatePreferences({ spaceName: null }).catch(saveFailed);
			},
			restore: () => {
				restoring
					.run(async () => {
						await restorePurchases();
					})
					.catch(() => undefined);
			},
			save: (trimmed) => {
				if (!editing || saving.isBusy()) {
					return;
				}
				if (editing.kind === "space") {
					close();
					if (
						space !== undefined &&
						spaceUnchanged(space, trimmed, COMPANION_FALLBACK_NAME)
					) {
						return;
					}
					updatePreferences({ spaceName: trimmed }).catch(saveFailed);
					return;
				}
				saveName(trimmed).catch(() => undefined);
			},
			setDraft: (draft) => {
				setServerError(null);
				setEditing((open) => (open ? { ...open, draft } : open));
			},
		},
		state: {
			companion: COMPANION_FALLBACK_NAME,
			dialog: editing && {
				...editing,
				error: serverError ?? nameError(editing.kind, editing.draft),
			},
			logOutNeeds,
			logOutOpen,
			name,
			onlyHere,
			plus: plusStatus === "loading" ? undefined : plusStatus === "plus",
			restoring: restoring.busy,
			signIn: user
				? signInOf(user.externalAccounts.map((a) => a.provider ?? ""))
				: undefined,
			space,
		},
	};
}
