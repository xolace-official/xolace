import { PIECE_LENGTHS_S, piecePrice } from "@xolace/backend/shared";
import { Presets } from "react-native-pulsar";
import { AppMenu } from "@/components/shared/app-menu";
import { MenuChip } from "@/components/shared/menu-chip";
import { PIECES_COPY as C } from "../copy";
import { lengthLabel } from "../pieces-model";

/** The length, 30 s to 3 min, each with its price: a HeroUI menu from a capsule. */
export function LengthMenu({
	value,
	onChange,
}: {
	value: number;
	onChange: (lengthS: number) => void;
}) {
	return (
		<AppMenu
			align="start"
			items={PIECE_LENGTHS_S.map((s) => ({
				key: String(s),
				label: C.lengthOption(lengthLabel(s), piecePrice(s)),
				selected: s === value,
			}))}
			onPick={(s) => {
				Presets.System.selection();
				onChange(Number(s));
			}}
			placement="top"
		>
			<MenuChip
				icon={{ android: "schedule", ios: "clock" }}
				label={lengthLabel(value)}
				testID="piece-length"
			/>
		</AppMenu>
	);
}
