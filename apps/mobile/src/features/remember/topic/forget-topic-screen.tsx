import { MEMORY_TOPIC_MAX_CHARS } from "@xolace/backend/shared";
import { Stack } from "expo-router";
import { ScrollView, TextInput, View } from "react-native";
import {
	Footnote,
	SectionTitle,
	SettingsCard,
} from "@/components/settings-kit/parts";
import { REMEMBER_COPY as C } from "@/features/remember/copy";
import { Action } from "@/features/remember/list/action";
import { useForgetTopicScreen } from "@/features/remember/topic/forget-topic-data";
import { TopicPreview } from "@/features/remember/topic/topic-preview";
import { useHeaderOptions } from "@/lib/header-options";
import { useTokenColor } from "@/lib/use-token-color";

/**
 * Forget a topic (#1081): they say what it's about in their words, see exactly which items
 * go, untick any that should stay, and confirm. Nothing happens before the confirm.
 */
export function ForgetTopicScreen() {
	const { state, actions } = useForgetTopicScreen();
	const header = useHeaderOptions("small");
	const muted = useTokenColor("muted");
	const foreground = useTokenColor("foreground");
	const asking = state.preview === null;
	return (
		<>
			<Stack.Screen
				options={{ ...header, headerShown: true, title: C.topic.title }}
			/>
			<ScrollView
				className="bg-background"
				contentContainerClassName="pt-1 pb-10"
				contentInsetAdjustmentBehavior="automatic"
				keyboardShouldPersistTaps="handled"
				testID="topic-screen"
			>
				<View className="mt-4">
					<SectionTitle>{C.topic.ask}</SectionTitle>
					<SettingsCard>
						<TextInput
							accessibilityLabel={C.topic.ask}
							autoCapitalize="none"
							autoCorrect={false}
							autoFocus
							className="px-4 py-3.5 text-[16px]"
							maxLength={MEMORY_TOPIC_MAX_CHARS}
							onChangeText={actions.setDraft}
							onSubmitEditing={actions.showPreview}
							placeholder={C.topic.placeholder}
							placeholderTextColor={muted}
							returnKeyType="search"
							spellCheck={false}
							style={{ color: foreground }}
							testID="topic-field"
							value={state.draft}
						/>
					</SettingsCard>
					{state.reachNote ? <Footnote>{state.reachNote}</Footnote> : null}
				</View>
				{asking ? (
					<View className="mt-4 flex-row px-5">
						<Action
							disabled={state.draft.trim().length === 0}
							label={C.topic.preview}
							onPress={actions.showPreview}
							testID="topic-preview"
							tone="accent"
						/>
					</View>
				) : null}
				<TopicPreview />
			</ScrollView>
		</>
	);
}
