import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";
import { usePiecesScreen } from "../pieces-data";

const GLYPH = 17;

/** The full-width way into the composer. */
export function MakePill() {
	const { actions } = usePiecesScreen();
	const page = useTokenColor("background");
	return (
		<GlassButton
			accessibilityLabel={C.make}
			accessibilityRole="button"
			className="mb-3 h-12 flex-row items-center justify-center gap-2"
			onPress={actions.openComposer}
			testID="make-pill"
		>
			<Icon color={page} name={{ android: "add", ios: "plus" }} size={GLYPH} />
			<AppText color="background" variant="callout" weight="semibold">
				{C.make}
			</AppText>
		</GlassButton>
	);
}
