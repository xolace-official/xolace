import { useAuth } from "@clerk/expo";
import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation, useQuery } from "convex/react";
import { router, useNavigation } from "expo-router";
import { useEffect, useState } from "react";
import { toast } from "@/components/shared/toast";
import { CHAT_V1_MOUNTED } from "@/features/chat/mounted";
import { usePlusEntitlement } from "@/features/purchases/use-plus-entitlement";
import { DELETE_COPY, type SheetKind } from "@/features/settings/privacy/copy";
import type { DeleteSheet } from "@/features/settings/privacy/delete/delete-sheet-data";
import {
	deletionAlreadyRequested,
	kitRecord,
	kitWaiting,
} from "@/features/settings/privacy/privacy-model";
import { convexErrorCode } from "@/lib/convex-error-code";
import { useSingleFlight } from "@/lib/use-single-flight";
import { clearingWidget } from "@/lib/widgets/widget-store";
import { useAppStore } from "@/store/store";

export function useDeleteSheet(
	kind: SheetKind,
	{
		onAccountDeleted,
		onDataWiped,
	}: { onAccountDeleted: () => void; onDataWiped: () => Promise<void> }
): DeleteSheet {
	const requestDataWipe = useMutation(api.users.requestDataWipe);
	const requestDeletion = useMutation(api.users.requestDeletion);
	const auth = useAuth();
	const { userId } = auth;
	const signOut = clearingWidget(auth.signOut);
	const { status } = usePlusEntitlement();
	const navigation = useNavigation();
	const flight = useSingleFlight();
	const [deleted, setDeleted] = useState(false);
	const locked = flight.busy || deleted;
	// Null with kits switched off: nothing is said of them then. Not asked once
	// they confirm, since a deleted account may not ask, and the sheet goes on
	// saying what it said.
	const asked = useQuery(api.kits.mine.made, locked ? "skip" : {});
	const [made, setMade] = useState(asked);
	if (asked !== undefined && asked !== made) {
		setMade(asked);
	}
	const live = useQuery(
		api.chat.reads.status,
		CHAT_V1_MOUNTED && !locked ? {} : "skip"
	)?.live;
	const [chat, setChat] = useState(live === true);
	if (live !== undefined && live !== chat) {
		setChat(live);
	}

	// biome-ignore lint/plugin/no-unreasoned-effect: turns the navigator's swipe-to-close off while deletion is locked.
	useEffect(() => {
		navigation.setOptions({ gestureEnabled: !locked });
	}, [navigation, locked]);

	const deleteData = async () => {
		await requestDataWipe();
		await onDataWiped();
		if (navigation.isFocused()) {
			router.back();
		}
	};

	const deleteAccount = async () => {
		try {
			await requestDeletion();
		} catch (error) {
			if (!deletionAlreadyRequested(convexErrorCode(error))) {
				throw error;
			}
		}
		setDeleted(true);
		onAccountDeleted();
		if (userId) {
			useAppStore.getState().clearAccountFlags(userId);
		}
		// The server has the request: a sign-out Clerk refuses doesn't make it a failed deletion.
		await signOut().catch((error: unknown) => captureException(error));
	};

	const confirm = async () => {
		const remove = kind === "data" ? deleteData : deleteAccount;
		try {
			await remove();
			toast(DELETE_COPY.sheets[kind].done);
		} catch {
			toast(DELETE_COPY.failed.title, {
				description: DELETE_COPY.failed.description,
				variant: "danger",
			});
		}
	};

	return {
		actions: {
			confirm: () => {
				flight.run(confirm).catch(() => undefined);
			},
			keep: () => {
				if (!locked) {
					router.back();
				}
			},
		},
		state: {
			busy: flight.busy,
			chat,
			deleted,
			kind,
			kits: { record: kitRecord(made), waiting: kitWaiting(made) },
			plus: status,
		},
	};
}
