import { Button, ContextMenu, RNHostView } from "@expo/ui/swift-ui";
import type { ReactElement } from "react";
import { ThemedHost } from "@/components/shared/themed-host";
import { COPY } from "../copy";

interface Props {
	children: ReactElement;
	onHide: () => void;
	onReport: () => void;
}

export function CardMenu({ onReport, onHide, children }: Props) {
	return (
		<ThemedHost matchContents={{ vertical: true }}>
			<ContextMenu>
				<ContextMenu.Items>
					<Button
						label={COPY.menu.report}
						onPress={onReport}
						systemImage="exclamationmark.bubble"
					/>
					<Button
						label={COPY.menu.hide}
						onPress={onHide}
						systemImage="eye.slash"
					/>
				</ContextMenu.Items>
				<ContextMenu.Trigger>
					<RNHostView matchContents={{ vertical: true }}>{children}</RNHostView>
				</ContextMenu.Trigger>
			</ContextMenu>
		</ThemedHost>
	);
}
