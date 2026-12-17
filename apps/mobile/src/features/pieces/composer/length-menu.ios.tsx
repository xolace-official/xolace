import { Button, HStack, Image, Menu, Text } from "@expo/ui/swift-ui";
import {
	background,
	font,
	foregroundStyle,
	padding,
	shapes,
} from "@expo/ui/swift-ui/modifiers";
import { PIECE_LENGTHS_S, piecePrice } from "@xolace/backend/shared";
import { Presets } from "react-native-pulsar";
import { ThemedHost } from "@/components/shared/themed-host";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";
import { lengthLabel } from "../pieces-model";

const CHIP_PADDING = { horizontal: 12, vertical: 7 };
const CHIP_FONT = { size: 14, weight: "semibold" } as const;
const CLOCK = 12;
const CHEVRON = 9;
const GAP = 5;

/** The length, 30 s to 3 min, each with its price: a native menu in a capsule. */
export function LengthMenu({
	value,
	onChange,
}: {
	value: number;
	onChange: (lengthS: number) => void;
}) {
	const surface = useTokenColor("surface-secondary");
	const ink = useTokenColor("foreground");
	return (
		<ThemedHost matchContents>
			<Menu
				label={
					<HStack
						modifiers={[
							padding(CHIP_PADDING),
							background(surface, shapes.capsule()),
						]}
						spacing={GAP}
					>
						<Image color={ink} size={CLOCK} systemName="clock" />
						<Text modifiers={[font(CHIP_FONT), foregroundStyle(ink)]}>
							{lengthLabel(value)}
						</Text>
						<Image color={ink} size={CHEVRON} systemName="chevron.down" />
					</HStack>
				}
			>
				{PIECE_LENGTHS_S.map((s) => (
					<Button
						key={s}
						label={C.lengthOption(lengthLabel(s), piecePrice(s))}
						onPress={() => {
							Presets.System.selection();
							onChange(s);
						}}
						systemImage={s === value ? "checkmark" : undefined}
					/>
				))}
			</Menu>
		</ThemedHost>
	);
}
