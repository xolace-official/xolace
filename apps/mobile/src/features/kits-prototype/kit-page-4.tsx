// PROTOTYPE (#1192) kit page 4, "Album": references from the sample apps.
// Apple Music's album page (expo-ui-examples listen-now) for the top; Bluesky's starter
// pack landing for "what you'll get"; amber's pile cover and zoom; Bluesky's quiet
// "Something wrong?" footer. Adding needs no dialog: a haptic, the button turns into
// "In your kits", and a toast offers a way to them.
import { Link, router } from "expo-router";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { toast } from "@/components/shared/toast";
import { playAffirmativePress } from "@/lib/haptics";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useTokenColor } from "@/lib/use-token-color";
import { ItemCards, PersonCard } from "./kit-page-2";
import { KitPile } from "./kit-pile";
import { remixLine, type ShelfKit } from "./shelf-fixtures";
import { MakerLine, reportKit } from "./shelf-parts";
import { toggleInstall, useShelf } from "./shelf-store";

export function addKit(kit: ShelfKit) {
	playAffirmativePress();
	toggleInstall(kit.id);
	toast("Added to your kits", {
		action: { label: "View", onPress: () => router.push("/kits-prototype") },
		description: "Xolace offers one of these when it fits.",
		variant: "success",
	});
}

function Actions({ kit }: { kit: ShelfKit }) {
	const { installed } = useShelf();
	const ink = useTokenColor("accent-ink");
	const fg = useTokenColor("foreground");
	const has = installed.includes(kit.id);
	return (
		<View className="w-full flex-row gap-3">
			{has ? (
				<View className="h-12 flex-[2] flex-row items-center justify-center gap-1.5 rounded-full bg-accent-wash">
					<Icon
						color={ink}
						name={{ android: "check_circle", ios: "checkmark.circle.fill" }}
						size={17}
					/>
					<AppText color="accentInk" variant="callout" weight="semibold">
						In your kits
					</AppText>
				</View>
			) : (
				<GlassButton
					className="h-12 flex-[2] flex-row items-center justify-center gap-1.5 rounded-full"
					fill="accent"
					onPress={() => addKit(kit)}
				>
					<AppText color="accentForeground" variant="callout" weight="semibold">
						Add to my kits
					</AppText>
				</GlassButton>
			)}
			<GlassButton
				className="h-12 flex-1 flex-row items-center justify-center gap-1.5 rounded-full"
				fill="secondary"
				onPress={() => undefined}
			>
				<Icon
					color={fg}
					name={{ android: "ios_share", ios: "square.and.arrow.up" }}
					size={15}
				/>
				<AppText variant="callout" weight="semibold">
					Share
				</AppText>
			</GlassButton>
		</View>
	);
}

export function KitPage4({ kit }: { kit: ShelfKit }) {
	const reduced = useEffectiveReducedMotion();
	const remix = remixLine(kit);
	return (
		<View className="gap-7 pt-2">
			<View className="items-center gap-2 px-6">
				<View>
					<KitPile cover={kit.cover} size={168} />
					{reduced ? null : (
						<Link.AppleZoomTarget>
							<View
								className="absolute top-0 left-1"
								pointerEvents="none"
								style={{ height: 168, width: 168 }}
							/>
						</Link.AppleZoomTarget>
					)}
				</View>
				<AppText center className="mt-2" variant="headlineL">
					{kit.name}
				</AppText>
				<MakerLine maker={kit.maker} size="callout" />
				<AppText center color="muted" variant="footnote">
					{`${kit.needs.join(" · ")} · ${kit.items.length} things to try`}
				</AppText>
				<AppText center className="mt-1" variant="body">
					{`For ${kit.forWhen.charAt(0).toLowerCase()}${kit.forWhen.slice(1)}`}
				</AppText>
				{remix ? (
					<AppText center color="subtle" variant="caption">
						{remix}
					</AppText>
				) : null}
				<View className="mt-3 w-full">
					<Actions kit={kit} />
				</View>
			</View>
			<View className="gap-3">
				<View className="px-4">
					<AppText variant="headline">What you'll get</AppText>
					<AppText color="muted" variant="footnote">
						Each one becomes yours to change. Use what helps, skip the rest.
					</AppText>
				</View>
				<ItemCards kit={kit} />
			</View>
			<View className="px-4">
				<PersonCard kit={kit} />
			</View>
			<PressScale
				className="px-4"
				onPress={() => reportKit(kit, () => router.back())}
			>
				<AppText color="muted" variant="footnote">
					Something wrong with this kit?{" "}
					<AppText color="accent" variant="footnote">
						Let us know
					</AppText>
				</AppText>
			</PressScale>
		</View>
	);
}
