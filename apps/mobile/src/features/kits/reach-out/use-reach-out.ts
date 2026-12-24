import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation, useQuery } from "convex/react";
import {
	PermissionStatus,
	presentContactPickerAsync,
	requestPermissionsAsync,
} from "expo-contacts/legacy";
import { router, useNavigation } from "expo-router";
import { Platform } from "react-native";
import { toast } from "@/components/shared/toast";
import { MINUTE_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { playAffirmativePress } from "@/lib/haptics";
import { accountClears } from "@/lib/storage/account-device-data";
import { useSingleFlight } from "@/lib/use-single-flight";
import { REACH_OUT } from "../copy";
import { deviceFillKey } from "../items/device-fills";
import { contactName, reachableNumber } from "../items/plain-item-model";
import { deviceKeyNow, keepContact } from "../items/reach-out-memory";
import type { ReachOutScreenData } from "./reach-out-data";

/**
 * Fills a kit's reach out slot (#1235): with one of their people (the server
 * keeps the memory item's id), or a phone contact (the server keeps only
 * "filled on this device"; the contact stays in this phone's store).
 */
export function useReachOut({
	installId,
	itemKey,
	slot,
}: {
	installId: string;
	itemKey: string;
	slot: string;
}): ReachOutScreenData {
	const read = useQuery(api.kits.install.people, {
		now: useQueryNow(MINUTE_MS),
	});
	const setReachOut = useMutation(api.kits.install.setReachOut);
	const { run } = useSingleFlight();
	const navigation = useNavigation();
	const key = deviceFillKey(installId, itemKey);

	/** Saved: closes the sheet, unless they swiped it away meanwhile, when back would close the page under it. */
	const close = () => {
		playAffirmativePress();
		if (navigation.isFocused()) {
			router.back();
		}
	};

	const save = async (
		fill:
			| { personItemId: Id<"memory_items"> }
			| { deviceKey: string; onDevice: true }
	) => {
		const result = await setReachOut({
			fill,
			installId: installId as Id<"kit_installs">,
			itemKey,
		}).catch((error: unknown) => {
			captureException(error);
			return null;
		});
		if (!result?.ok) {
			toast(REACH_OUT.failed, { variant: "danger" });
		}
		return result?.ok === true;
	};

	// One at a time: a second tap would save again and close the page under the sheet too.
	const pickPerson = (personItemId: string) =>
		run(async () => {
			const since = accountClears();
			if (await save({ personItemId: personItemId as Id<"memory_items"> })) {
				keepContact(key, null, since);
				close();
			}
		});

	const pickContact = () => run(chooseContact);

	const chooseContact = async () => {
		if (Platform.OS === "android") {
			const { status } = await requestPermissionsAsync();
			if (status !== PermissionStatus.GRANTED) {
				return;
			}
		}
		const contact = await presentContactPickerAsync().catch(
			(error: unknown) => {
				captureException(error);
				return null;
			}
		);
		if (!contact) {
			return;
		}
		const number = reachableNumber(contact.phoneNumbers);
		if (!number) {
			toast(REACH_OUT.noNumber, { variant: "warning" });
			return;
		}
		const since = accountClears();
		if (await save({ deviceKey: deviceKeyNow(), onDevice: true })) {
			keepContact(
				key,
				{ contactId: contact.id, name: contactName(contact, number), number },
				since
			);
			close();
		}
	};

	if (read === undefined) {
		return {
			actions: { pickContact, pickPerson },
			state: { phase: "loading" },
		};
	}
	return {
		actions: { pickContact, pickPerson },
		state: read
			? {
					people: read.people,
					personalMemory: read.personalMemory,
					phase: "ready",
					slot,
				}
			: { phase: "closed" },
	};
}
