/**
 * Settings › Widget (`/settings/widget`), also opened by the locked "Within
 * reach" badge: a preview of the widget and how to add it. On Android it
 * offers the launcher's own "Add to home screen" sheet (`canRequestPin` /
 * `requestPinWidget` in `modules/widget-info`). iOS has no such API, so it
 * lists the steps, and so does a build without those methods.
 */
import { ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { AddSection } from "@/features/settings/widget/add/add-section";
import { WIDGET_SETUP_COPY as C } from "@/features/settings/widget/copy";
import { WidgetPreview } from "@/features/settings/widget/preview/widget-preview";
import { StepGroups } from "@/features/settings/widget/steps/step-groups";

/** Settings › Widget: what the widget shows, and how to put it on a screen. */
export function WidgetSetupScreen() {
	return (
		<ScrollView
			className="bg-background"
			contentContainerClassName="pt-3 pb-10"
			contentInsetAdjustmentBehavior="automatic"
		>
			<WidgetPreview />
			<View className="gap-1.5 px-8 pt-6">
				<AppText
					className="text-[20px] leading-[26px]"
					variant="title"
					weight="semibold"
				>
					{C.intro.title}
				</AppText>
				<AppText
					className="text-[15px] text-foreground/70 leading-[21px]"
					variant="body"
				>
					{C.intro.body}
				</AppText>
			</View>
			<AddSection />
			<StepGroups />
		</ScrollView>
	);
}
