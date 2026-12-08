import { formatChangedAt } from "@/features/outreach-channels/types";

/** Who set a setting last and when, or that the coded default holds. */
export function ChangedLine({
	setting,
	fallback,
}: {
	setting: { updatedAt?: number; updatedBy?: string };
	fallback: string;
}) {
	return (
		<p className="type-small text-ink-muted tabular-nums">
			{setting.updatedAt === undefined
				? `${fallback}: no admin has changed it`
				: `Last changed ${formatChangedAt(setting.updatedAt)} by ${setting.updatedBy ?? "an admin"}`}
		</p>
	);
}
