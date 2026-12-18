import { Button, ContextMenu, RNHostView } from "@expo/ui/swift-ui";
import type { ComponentProps, ReactElement } from "react";
import { ThemedHost } from "@/components/shared/themed-host";

interface Props {
	children: ReactElement;
	icon: ComponentProps<typeof Button>["systemImage"];
	label: string;
	onPress: () => void;
	width?: number;
}

export function HomeMenu({ label, icon, onPress, children, width }: Props) {
	return (
		<ThemedHost
			matchContents={{ vertical: true }}
			style={width ? { width } : undefined}
		>
			<ContextMenu>
				<ContextMenu.Items>
					{/* biome-ignore lint/a11y/useValidAriaRole: SwiftUI's button role, not an ARIA role. */}
					<Button
						label={label}
						onPress={onPress}
						role="destructive"
						systemImage={icon}
					/>
				</ContextMenu.Items>
				<ContextMenu.Trigger>
					<RNHostView matchContents={{ vertical: true }}>{children}</RNHostView>
				</ContextMenu.Trigger>
			</ContextMenu>
		</ThemedHost>
	);
}
