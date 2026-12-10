import { Pressable } from "react-native";
import { AppMenu } from "@/components/shared/app-menu";
import { GlassGroup } from "@/components/shared/glass-group";
import { Icon } from "@/components/shared/icon";
import { useTokenColor } from "@/lib/use-token-color";
import { TALK_COPY } from "../copy";
import { LAYOUT } from "../motion/talk-motion";
import { type TalkMenuProps, talkMenu } from "./talk-menu-items";

const GLYPH = 22;

/** Talk's ⋯ in the corner: mute, help and the two ways to end, as a HeroUI menu. */
export function TalkMenu(props: TalkMenuProps) {
	const foreground = useTokenColor("foreground");
	const { title, items } = talkMenu(props);
	return (
		<GlassGroup
			className="absolute p-0"
			style={{ right: LAYOUT.gutter, top: props.top }}
		>
			<AppMenu
				items={items.map((item) => ({
					description: item.subtitle,
					disabled: !item.enabled,
					key: item.key,
					label: item.label,
				}))}
				onPick={(key) => items.find((i) => i.key === key)?.onPress()}
				title={title}
			>
				<Pressable
					accessibilityLabel={TALK_COPY.start.options}
					accessibilityRole="button"
					className="items-center justify-center"
					style={{ height: LAYOUT.button, width: LAYOUT.button }}
					testID="talk-menu"
				>
					<Icon
						color={foreground}
						name={{ android: "more_vert", ios: "ellipsis" }}
						size={GLYPH}
					/>
				</Pressable>
			</AppMenu>
		</GlassGroup>
	);
}
