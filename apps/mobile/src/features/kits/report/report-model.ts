import type { api } from "@xolace/backend/api";
import { KIT_SERIOUS_REPORT_REASONS } from "@xolace/backend/shared";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { KIT_REPORTING } from "./copy";

type SendArgs = FunctionArgs<typeof api.kits.report.send>;
export type ReportSurface = SendArgs["surface"];
/** What a choice stores: a reason, with `spam` on something else alone. */
export type KitReport = Pick<SendArgs, "reason" | "spam">;

const SURFACES = ["shelf", "page", "installed"] as const;

/** Where it was reported from, from the sheet's param; anything else is the kit's page. */
export const reportSurface = (param: string | undefined): ReportSurface =>
	SURFACES.find((known) => known === param) ?? "page";

/** One line of the sheet: it sends a report, or asks what could hurt someone. */
export interface ReportChoice {
	id: string;
	label: string;
	sends: KitReport | "ask_what_hurts";
}

/** The five friendly choices (#1192), and what each one stores. */
export const REPORT_CHOICES: readonly ReportChoice[] = [
	{
		id: "hurt",
		label: KIT_REPORTING.choices.hurt,
		sends: "ask_what_hurts",
	},
	{
		id: "advice",
		label: KIT_REPORTING.choices.advice,
		sends: { reason: "medical_claims" },
	},
	{
		id: "person",
		label: KIT_REPORTING.choices.person,
		sends: { reason: "private_info" },
	},
	{
		id: "selling",
		label: KIT_REPORTING.choices.selling,
		sends: { reason: "something_else", spam: true },
	},
	{
		id: "other",
		label: KIT_REPORTING.choices.other,
		sends: { reason: "something_else" },
	},
];

/** What could hurt someone: every serious reason, each off the shelf at once. */
export const HURT_CHOICES: readonly ReportChoice[] =
	KIT_SERIOUS_REPORT_REASONS.map((reason) => ({
		id: reason,
		label: KIT_REPORTING.hurt.reasons[reason],
		sends: { reason },
	}));

/** Which question the sheet is on. */
export type ReportStep = "hurt" | "sent" | "what";

/**
 * What to say of a report that didn't go in; null for one that did. One for a kit
 * that closed meanwhile isn't kept, so nobody is thanked for it.
 */
export function refusedReport(
	result: FunctionReturnType<typeof api.kits.report.send> | null
): string | null {
	if (!result) {
		return KIT_REPORTING.failed;
	}
	if (result.ok) {
		return null;
	}
	if (result.code === "closed") {
		return KIT_REPORTING.closed;
	}
	return result.code === "too_many"
		? KIT_REPORTING.tooMany
		: KIT_REPORTING.failed;
}
