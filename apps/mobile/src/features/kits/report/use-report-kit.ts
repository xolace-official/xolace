import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { router, useNavigation } from "expo-router";
import { useState } from "react";
import { toast } from "@/components/shared/toast";
import { playSoftPress } from "@/lib/haptics";
import { useSingleFlight } from "@/lib/use-single-flight";
import { KIT_REPORTING } from "./copy";
import type { ReportSheetData } from "./report-data";
import {
	type ReportChoice,
	type ReportStep,
	type ReportSurface,
	refusedReport,
} from "./report-model";

/**
 * Reporting a kit, then keeping or hiding it (#1247). Nothing of it is ever
 * sent to PostHog: no event, no tap (`NO_AUTOCAPTURE`), no screen
 * (`lib/screen-name.ts`).
 */
export function useReportKit(
	kit: { kitId?: string; shareId?: string },
	surface: ReportSurface
): ReportSheetData {
	const send = useMutation(api.kits.report.send);
	const hideKit = useMutation(api.kits.report.hide);
	const [step, setStep] = useState<ReportStep>("what");
	const { busy, run } = useSingleFlight();
	const navigation = useNavigation();

	const close = () => {
		// Swiped away meanwhile: back would close the screen under it.
		if (navigation.isFocused()) {
			router.back();
		}
	};

	const pick = async ({ sends }: ReportChoice) => {
		if (sends === "ask_what_hurts") {
			setStep("hurt");
			return;
		}
		const result = await send({ ...kit, ...sends, surface }).catch(
			(error: unknown) => {
				captureException(error);
				return null;
			}
		);
		const refused = refusedReport(result);
		if (refused) {
			toast(refused, { variant: "danger" });
		} else {
			setStep("sent");
		}
	};

	const hide = async () => {
		try {
			// `closed`: gone from the shelf already, which is what they asked for.
			await hideKit(kit);
			toast(KIT_REPORTING.hidden, { haptic: playSoftPress });
			close();
		} catch (error) {
			captureException(error);
			toast(KIT_REPORTING.hideFailed, { variant: "danger" });
		}
	};

	return {
		actions: {
			back: () => setStep("what"),
			close,
			hide: () => {
				run(hide);
			},
			pick: (choice) => {
				run(() => pick(choice));
			},
		},
		state: { busy, step },
	};
}
