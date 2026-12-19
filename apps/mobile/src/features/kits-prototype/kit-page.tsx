// PROTOTYPE (#1192): a kit's page; the pill switches its layout. Throwaway.
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Alert, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { PressScale } from "@/components/shared/press-scale";
import { useHeaderOptions } from "@/lib/header-options";
import { KitMenuNative } from "./kit-menu-native";
import { KitPage1 } from "./kit-page-1";
import { KitPage2 } from "./kit-page-2";
import { KitPage3 } from "./kit-page-3";
import { KitPage4 } from "./kit-page-4";
import { kitById } from "./shelf-fixtures";
import { kitMenu, SafetyFooter } from "./shelf-parts";
import { toggleInstall, useShelf } from "./shelf-store";
import { ShelfSwitcher } from "./shelf-switcher";

function InstallBar({ id, name }: { id: string; name: string }) {
	const { installed } = useShelf();
	const insets = useSafeAreaInsets();
	const has = installed.includes(id);
	return (
		<View
			className="absolute inset-x-0 bottom-0 gap-2 border-border border-t bg-background px-4 pt-3"
			style={{ paddingBottom: insets.bottom + 64 }}
		>
			{has ? (
				<View className="flex-row items-center justify-between">
					<AppText color="accentInk" variant="callout" weight="semibold">
						In your kits
					</AppText>
					<PressScale
						onPress={() =>
							Alert.alert(
								`Remove ${name}?`,
								"Its items stop being your tools, and anything you changed in them goes too.",
								[
									{ style: "cancel", text: "Keep it" },
									{
										onPress: () => toggleInstall(id),
										style: "destructive",
										text: "Remove",
									},
								]
							)
						}
					>
						<AppText color="muted" variant="callout">
							Remove
						</AppText>
					</PressScale>
				</View>
			) : (
				<CtaButton
					label="Add to my kits"
					onPress={() => {
						toggleInstall(id);
						Alert.alert(
							"Added to your kits",
							"Each item is now one of your tools. Xolace offers one when it fits, and you can change any of them."
						);
					}}
				/>
			)}
		</View>
	);
}

export function KitPage() {
	const { id = "" } = useLocalSearchParams<{ id?: string }>();
	const { page } = useShelf();
	const header = useHeaderOptions();
	const insets = useSafeAreaInsets();
	const kit = kitById(id);
	if (!kit) {
		return null;
	}
	return (
		<View className="flex-1 bg-background">
			<Stack.Screen options={{ ...header, headerShown: true, title: "" }} />
			{page === "4" ? (
				<KitMenuNative kit={kit} />
			) : (
				<Stack.Toolbar placement="right">
					<Stack.Toolbar.Button
						accessibilityLabel="More"
						icon="ellipsis"
						onPress={() => kitMenu(kit, () => router.back())}
					/>
				</Stack.Toolbar>
			)}
			<ScrollView
				contentContainerStyle={{ paddingBottom: insets.bottom + 200 }}
				contentInsetAdjustmentBehavior="automatic"
			>
				{page === "1" ? <KitPage1 kit={kit} /> : null}
				{page === "2" ? <KitPage2 kit={kit} /> : null}
				{page === "3" ? <KitPage3 kit={kit} /> : null}
				{page === "4" ? <KitPage4 kit={kit} /> : null}
				<View className="px-4 pt-8">
					<SafetyFooter />
				</View>
			</ScrollView>
			{page === "4" ? null : <InstallBar id={kit.id} name={kit.name} />}
			<ShelfSwitcher bottom={8} dim="page" />
		</View>
	);
}
