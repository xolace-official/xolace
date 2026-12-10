import { Presets } from "react-native-pulsar";
import { AppMenu } from "@/components/shared/app-menu";
import { type ChoiceProps, labelOf } from "@/components/shared/choice-props";
import { MenuChip } from "@/components/shared/menu-chip";

/** Which country's lines: a HeroUI menu from a capsule. */
export function CountryMenu<T extends string>({
	options,
	value,
	onChange,
}: ChoiceProps<T>) {
	return (
		<AppMenu
			align="start"
			items={options.map((o) => ({
				key: o.id,
				label: o.label,
				selected: o.id === value,
			}))}
			onPick={(id) => {
				Presets.System.selection();
				onChange(id);
			}}
		>
			<MenuChip className="bg-surface" label={labelOf(options, value)} />
		</AppMenu>
	);
}
