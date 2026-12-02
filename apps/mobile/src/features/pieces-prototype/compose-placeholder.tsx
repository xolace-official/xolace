// PROTOTYPE (#987): a stand-in for the composer, which is its own ticket. Throwaway.
import { router } from "expo-router";
import { useState } from "react";
import { TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "./fixtures";

export function ComposePlaceholder() {
	const insets = useSafeAreaInsets();
	const [text, setText] = useState("");
	const muted = useTokenColor("muted");
	const fg = useTokenColor("foreground");
	return (
		<View
			className="flex-1 gap-4 bg-background px-5 pt-6"
			style={{ paddingBottom: insets.bottom + 16 }}
		>
			<AppText variant="title" weight="bold">
				{COPY.composer}
			</AppText>
			<AppText color="muted" variant="callout">
				{COPY.composerBody}
			</AppText>
			<View className="flex-1" />
			<View className="gap-3 rounded-card border-continuous bg-surface p-4">
				<TextInput
					multiline
					onChangeText={setText}
					placeholder={COPY.describe}
					placeholderTextColor={muted}
					style={{ color: fg, fontSize: 17, minHeight: 64 }}
					value={text}
				/>
				<GlassButton
					className="h-11 items-center justify-center"
					fill="accent"
					onPress={() => router.back()}
				>
					<AppText color="accentForeground" variant="callout" weight="semibold">
						{COPY.generate}
					</AppText>
				</GlassButton>
			</View>
		</View>
	);
}
