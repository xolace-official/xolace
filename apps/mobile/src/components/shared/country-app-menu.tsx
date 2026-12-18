import { Presets } from "react-native-pulsar";
import { AppMenu } from "@/components/shared/app-menu";
import { type ChoiceProps, labelOf } from "@/components/shared/choice-props";
import { MenuChip } from "@/components/shared/menu-chip";

/**
 * Which country's lines: a HeroUI menu from a capsule. Android's country menu, and iOS's
 * inside a layer above the app (`country-menu.ios.tsx`).
 */
export function CountryAppMenu<T extends string>({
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
