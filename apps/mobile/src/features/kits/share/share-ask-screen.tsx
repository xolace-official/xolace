import { KIT_LIMITS } from "@xolace/backend/shared";
import { TextInput, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { useScheme } from "@/design/scheme";
import { BODY_MAX_SCALE } from "@/design/type";
import { useSheetBottom } from "@/lib/keyboard/use-sheet-bottom";
import { KIT_SUBMIT } from "../submit/copy";
import { KIT_SHARE } from "./copy";
import { useShareAskScreen } from "./share-ask-data";

const COPY = KIT_SHARE.sheet;
const BOTTOM = 24;

/** The first name shown on the kit, asked for once. */
function NameField() {
	const { actions, state } = useShareAskScreen();
	const scheme = useScheme();
	return (
		<View className="gap-1.5">
			<AppText className="px-1" variant="footnote" weight="semibold">
				{COPY.name}
			</AppText>
			<View className="min-h-13 justify-center rounded-row bg-surface-secondary px-4 py-3">
				<TextInput
					accessibilityHint={COPY.nameHint}
					accessibilityLabel={COPY.name}
					autoCapitalize="words"
					autoComplete="given-name"
					autoCorrect={false}
					className="py-0 font-normal text-[17px] text-foreground"
					keyboardAppearance={scheme}
					maxFontSizeMultiplier={BODY_MAX_SCALE}
					maxLength={KIT_LIMITS.firstNameMaxChars}
					onChangeText={actions.setFirstName}
					placeholder={COPY.nameExample}
					placeholderTextColorClassName="accent-subtle"
					returnKeyType="done"
					testID="kit-share-name"
					value={state.firstName}
				/>
			</View>
			<AppText className="px-1" color="muted" variant="caption">
				{COPY.nameHint}
			</AppText>
		</View>
	);
}

/** One thing to know before sending: what it is, then what it means for them. */
function Note({
	line,
	testID,
	title,
}: {
	line?: string;
	testID: string;
	title: string;
}) {
	return (
		<View
			className="gap-1 rounded-card bg-accent-wash px-4 py-3"
			testID={testID}
		>
			<AppText variant="callout" weight="semibold">
				{title}
			</AppText>
			{line ? (
				<AppText color="muted" variant="footnote">
					{line}
				</AppText>
			) : null}
		</View>
	);
}

/** What the words still give away; nothing when they give away nothing. */
function WordingNote() {
	const { flagged } = useShareAskScreen().state.ask;
	if (flagged === 0) {
		return null;
	}
	return flagged === null ? (
		<Note
			line={COPY.unreadLine}
			testID="kit-share-unread"
			title={COPY.unread}
		/>
	) : (
		<Note
			line={COPY.flaggedLine}
			testID="kit-share-flagged"
			title={COPY.flagged(flagged)}
		/>
	);
}

/**
 * The sheet before a maker's link goes out (#1240): the first name to show, a
 * yes to their own piece going along, and how many parts still mention things
 * only they know. Only what's still open shows. A delisted kit's fix goes to the
 * team from here instead (#1247).
 */
export function ShareAskScreen() {
	const { actions, state } = useShareAskScreen();
	const { ask, busy, fix, ready } = state;
	const bottom = useSheetBottom(BOTTOM);
	const { agreeAndSend, line, send } = fix ? KIT_SHARE.sheetFix : COPY;
	const label = ask.piece ? agreeAndSend : send;
	const sending = fix ? KIT_SUBMIT.sending : KIT_SHARE.getting;
	return (
		<View
			className="gap-5 px-gutter pt-8"
			style={bottom}
			testID="kit-share-sheet"
		>
			<View className="gap-2">
				<AppText accessibilityRole="header" center variant="headline">
					{COPY.title}
				</AppText>
				<AppText center color="muted" variant="callout">
					{line}
				</AppText>
			</View>
			{ask.firstName ? <NameField /> : null}
			<WordingNote />
			{ask.piece ? <Note testID="kit-share-piece" title={COPY.piece} /> : null}
			<CtaButton
				busy={busy}
				disabled={busy || !ready}
				label={busy ? sending : label}
				onPress={actions.send}
				testID="kit-share-send"
			/>
		</View>
	);
}
