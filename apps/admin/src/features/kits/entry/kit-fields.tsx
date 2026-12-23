import { KIT_COVER_KEYS, KIT_LIMITS } from "@xolace/backend/shared";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldTitle,
} from "@xolace/ui/components/field";
import {
	ToggleGroup,
	ToggleGroupItem,
} from "@xolace/ui/components/toggle-group";
import type { Need } from "../shelf-model";
import type { KitDraft } from "./entry-model";
import { PickField } from "./pick-field";
import { TextField } from "./text-field";

const COVERS = KIT_COVER_KEYS.map((key) => ({
	label: `${key.charAt(0).toUpperCase()}${key.slice(1)}`,
	value: key as string,
}));

/** The kit's own words, its cover and, on a new one, its needs. */
export function KitFields({
	draft,
	needs,
	onChange,
}: {
	draft: KitDraft;
	/** None on a new version: they're set on the Shelf screen. */
	needs: readonly Need[] | null;
	onChange: (change: Partial<KitDraft>) => void;
}) {
	return (
		<FieldGroup>
			<TextField
				label="Name"
				maxLength={KIT_LIMITS.nameMaxChars}
				onChange={(name) => onChange({ name })}
				value={draft.name}
			/>
			<TextField
				label="For when…"
				maxLength={KIT_LIMITS.forWhenMaxChars}
				onChange={(forWhen) => onChange({ forWhen })}
				placeholder="The night before an exam"
				value={draft.forWhen}
			/>
			<PickField
				label="Cover"
				onPick={(coverKey) => onChange({ coverKey })}
				options={COVERS}
				value={draft.coverKey}
			/>
			{needs ? (
				<Field>
					<FieldTitle>Needs</FieldTitle>
					<ToggleGroup
						aria-label="Needs"
						multiple
						onValueChange={(next) => onChange({ needs: next as string[] })}
						value={draft.needs}
					>
						{needs
							.filter(({ active }) => active)
							.map(({ label, slug }) => (
								<ToggleGroupItem key={slug} value={slug}>
									{label}
								</ToggleGroupItem>
							))}
					</ToggleGroup>
					<FieldDescription>
						Up to {KIT_LIMITS.needsMax}: where people find it on the shelf.
					</FieldDescription>
				</Field>
			) : null}
		</FieldGroup>
	);
}
