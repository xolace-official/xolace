import { KIT_PARTNER_LIMITS } from "@xolace/backend/shared";
import { FieldGroup } from "@xolace/ui/components/field";
import { localToday } from "@/features/events/types";
import type { KitDraft } from "./entry-model";
import { PickField } from "./pick-field";
import { TextField } from "./text-field";

const MAKERS = [
	{ label: "Xolace team", value: "team" },
	{ label: "A partner", value: "partner" },
] as const satisfies { label: string; value: KitDraft["maker"] }[];

/** Whose kit it is; for a partner, that they approved this wording in writing. */
export function MakerFields({
	draft: { maker, partner },
	fixed,
	onChange,
}: {
	draft: KitDraft;
	/** A new version keeps its maker. */
	fixed: boolean;
	onChange: (change: Partial<KitDraft>) => void;
}) {
	const change = (part: Partial<KitDraft["partner"]>) =>
		onChange({ partner: { ...partner, ...part } });
	return (
		<FieldGroup>
			{fixed ? null : (
				<PickField
					label="Made by"
					onPick={(next) => onChange({ maker: next })}
					options={MAKERS}
					value={maker}
				/>
			)}
			{maker === "partner" ? (
				<>
					<TextField
						help="As people see it: “With ‹name›, vouched by Xolace”."
						label="Partner's name"
						maxLength={KIT_PARTNER_LIMITS.nameMaxChars}
						onChange={(name) => change({ name })}
						value={partner.name}
					/>
					<TextField
						label={`Wording approved in writing by ${partner.name.trim() || "the partner"} on`}
						max={localToday()}
						onChange={(approvedOn) => change({ approvedOn })}
						type="date"
						value={partner.approvedOn}
					/>
					<TextField
						help="For staff only: a link, or the folder and file it's in."
						label="Where the approval is kept"
						maxLength={KIT_PARTNER_LIMITS.keptAtMaxChars}
						onChange={(keptAt) => change({ keptAt })}
						value={partner.keptAt}
					/>
				</>
			) : (
				<p className="type-small text-ink-muted">
					It's credited to the Xolace team.
				</p>
			)}
		</FieldGroup>
	);
}
