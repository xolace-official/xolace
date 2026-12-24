import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation, useQuery } from "convex/react";
import { router, useNavigation } from "expo-router";
import { useState } from "react";
import { toast } from "@/components/shared/toast";
import { playAffirmativePress } from "@/lib/haptics";
import { useSingleFlight } from "@/lib/use-single-flight";
import { KIT_UPDATE } from "./copy";
import type { UpdateScreenData } from "./update-data";
import {
	chosenOn,
	type KitUpdateState,
	type MakersChoice,
	toggled,
	type UpdateSummary,
} from "./update-model";

/**
 * Taking a kit's newer version (#1243). Update names the version shown, so
 * what they get is what they read. "Not now" calls nothing. No event is sent:
 * kit updates aren't measured in v1 (#1223).
 */
export function useKitUpdate(installId: string | undefined): UpdateScreenData {
	const asked = useQuery(
		api.kits.install.updateSummary,
		installId ? { installId } : "skip"
	);
	const read = installId ? asked : null;
	const apply = useMutation(api.kits.install.applyUpdate);
	const [choice, setChoice] = useState<MakersChoice | null>(null);
	/** The one being taken: its summary goes the moment it's in, before the sheet does. */
	const [taking, setTaking] = useState<UpdateSummary | null>(null);
	const updating = useSingleFlight();
	const navigation = useNavigation();
	const summary = taking ?? read;
	const makersFor = summary ? chosenOn(choice, summary.version) : [];

	const update = () =>
		updating.run(async () => {
			if (!summary) {
				return;
			}
			setTaking(summary);
			const result = await apply({
				// The sheet says the kit is unchecked, right above Update.
				acknowledgedUnreviewed: summary.linkOnly === true,
				// The summary was read from it, so it is one.
				installId: installId as Id<"kit_installs">,
				makersFor: [...makersFor],
				version: summary.version,
			}).catch((error: unknown) => {
				captureException(error);
				return null;
			});
			if (result?.ok) {
				toast(KIT_UPDATE.done, { haptic: playAffirmativePress });
				// Swiped away meanwhile: back would close Your kits under it.
				if (navigation.isFocused()) {
					router.back();
				}
				return;
			}
			setTaking(null);
			if (!result) {
				toast(KIT_UPDATE.failed, { variant: "danger" });
			} else if (result.code !== "closed") {
				// A newer one was sent meanwhile, and the sheet now shows it.
				toast(KIT_UPDATE.changedAgain, { variant: "warning" });
			}
		});

	const state = (): KitUpdateState => {
		if (summary === undefined) {
			return { phase: "loading" };
		}
		return summary
			? { makersFor, phase: "ready", summary, updating: updating.busy }
			: { phase: "none" };
	};

	return {
		actions: {
			notNow: () => router.back(),
			toggleMakers: (itemKey) => {
				if (summary) {
					const { version } = summary;
					setChoice((now) => ({
						keys: toggled(chosenOn(now, version), itemKey),
						version,
					}));
				}
			},
			update: () => {
				update();
			},
		},
		state: state(),
	};
}
