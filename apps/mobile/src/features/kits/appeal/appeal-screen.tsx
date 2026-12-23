import { KIT_REVIEW } from "@xolace/backend/shared";
import { Stack } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { useHeaderOptions } from "@/lib/header-options";
import { NO_AUTOCAPTURE } from "@/lib/no-autocapture";
import { WordsField } from "../make/item/words-field";
import { ShareCare } from "../share/share-care";
import { useAppealScreen } from "./appeal-data";
import { APPEAL } from "./copy";

/** A note to the team about a kit it turned down (#1245): sent once, read by someone else. */
export function AppealScreen() {
	const {
		actions: { closeCare, send },
		state: { care, sending },
	} = useAppealScreen();
	const [note, setNote] = useState("");
	return (
		<View className="flex-1 bg-background" {...NO_AUTOCAPTURE}>
			<Stack.Screen
				options={{ ...useHeaderOptions("small"), title: APPEAL.title }}
			/>
			<KeyboardAvoidingView
				automaticOffset
				behavior="padding"
				style={{ flex: 1 }}
			>
				<ScrollView
					contentContainerClassName="gap-5 px-gutter pt-4 pb-8"
					contentInsetAdjustmentBehavior="automatic"
					keyboardShouldPersistTaps="handled"
					pointerEvents={sending ? "none" : "auto"}
					testID="kit-appeal"
				>
					<AppText color="muted" variant="callout">
						{APPEAL.line}
					</AppText>
					<WordsField
						autoFocus
						example={APPEAL.note.example}
						hint={APPEAL.note.hint}
						label={APPEAL.note.label}
						max={KIT_REVIEW.appealNoteMaxChars}
						onChange={setNote}
						testID="kit-appeal-note"
						value={note}
					/>
				</ScrollView>
				<View className="bg-background px-gutter pt-3 pb-safe-offset-3">
					<CtaButton
						busy={sending}
						disabled={sending || note.trim() === ""}
						label={sending ? APPEAL.sending : APPEAL.send}
						onPress={() => send(note)}
						testID="kit-appeal-send"
					/>
				</View>
			</KeyboardAvoidingView>
			<ShareCare share={{ care, closeCare }} />
		</View>
	);
}
