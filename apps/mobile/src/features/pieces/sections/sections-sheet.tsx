import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CareSheet } from "@/components/shared/care-sheet";
import { KEYBOARD_GAP } from "@/lib/keyboard/keyboard-lift-math";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { PIECES_COPY as C } from "../copy";
import { useSectionsSheet } from "./sections-data";
import { SheetEmpty } from "./sheet-empty";
import { SheetHeader } from "./sheet-header";
import { SheetPlanView } from "./sheet-plan";
import { StyleHint } from "./style-hint";

const UNDER = 24;
/** Under the field being typed in: room for why a style wasn't added (#1040). */
const NOTICE_ROOM = 44;

/**
 * The Sections sheet over the composer (#1001): Xolace drafts the parts of
 * the piece from the description, for free, and the maker renames them,
 * sets their lengths, adds styles or takes them off, writes each sung
 * part's lines and adds or removes parts. ✓ keeps the plan for the next piece; ✕ leaves it.
 */
export function SectionsSheet() {
	const { state, actions } = useSectionsSheet();
	const insets = useSafeAreaInsets();
	const reduced = useEffectiveReducedMotion();
	return (
		<View className="flex-1">
			{/* Keeps the field being typed in over the keyboard (#1040). */}
			<KeyboardAwareScrollView
				// Under the hint, a screen reader stays on the hint (Android has no modal view).
				accessibilityElementsHidden={state.hint.open}
				bottomOffset={KEYBOARD_GAP + NOTICE_ROOM}
				contentContainerClassName="gap-3"
				contentContainerStyle={{ paddingBottom: insets.bottom + UNDER }}
				importantForAccessibility={
					state.hint.open ? "no-hide-descendants" : "auto"
				}
				keyboardDismissMode="interactive"
				keyboardShouldPersistTaps="handled"
				stickyHeaderIndices={[0]}
			>
				<SheetHeader />
				<View className="gap-3 px-4">
					{state.description ? (
						<AppText color="muted" numberOfLines={2} variant="footnote">
							{C.sectionsSheet.quoted(state.description)}
						</AppText>
					) : null}
					{state.notice ? (
						<AppText
							color="dangerInk"
							testID="sections-notice"
							variant="footnote"
						>
							{state.notice}
						</AppText>
					) : null}
					{state.sheet ? <SheetPlanView sheet={state.sheet} /> : <SheetEmpty />}
				</View>
			</KeyboardAwareScrollView>
			<StyleHint reduced={reduced} />
			{/* Words that read as a crisis: nothing drafted, the words kept. */}
			<CareSheet
				copy={C.care}
				from="piece"
				onClose={actions.closeCare}
				onLeave={actions.closeCare}
				open={state.care}
				reduced={reduced}
			/>
		</View>
	);
}
