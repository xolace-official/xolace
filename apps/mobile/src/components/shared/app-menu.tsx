import { Menu, Separator } from "heroui-native";
import {
	Fragment,
	type ReactElement,
	type ReactNode,
	useCallback,
	useState,
} from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import { ScopedTheme, useUniwind } from "uniwind";
import {
	useCloseOnLayerBack,
	useLayerPortal,
} from "@/components/shared/layer-portal";
import { findVariant, themeVariant } from "@/design/themes";
import { useClosesOnTap } from "@/lib/open-boxes";

/** One row of an `AppMenu`. */
export interface AppMenuItem<K extends string> {
	/** Drawn in the danger colour while it can be picked. */
	danger?: boolean;
	/** A second line under the label: what it does, or why it's off. */
	description?: string | null;
	disabled?: boolean;
	/** A line above this row. */
	divider?: boolean;
	key: K;
	label: string;
	/** The menu's current choice, checked. Give it on every row of a picker. */
	selected?: boolean;
}

interface Props<K extends string> {
	align?: "start" | "center" | "end";
	/**
	 * The trigger: one pressable that takes a ref, measured to anchor the
	 * menu. Its own `onPress` still runs, after the menu opens.
	 */
	children: ReactElement;
	/** Drawn in the theme's dark variant, over a dark surface (the player). */
	dark?: boolean;
	isDisabled?: boolean;
	items: readonly AppMenuItem<K>[];
	/** A long press opens it. A tap is only the trigger's own. */
	onHold?: boolean;
	/** It opened, or closed. */
	onOpen?: (isOpen: boolean) => void;
	onPick: (key: K) => void;
	placement?: "top" | "bottom";
	/** A heading over the rows, not pickable. */
	title?: string;
	width?: number;
}

const WIDTH = 248;
// Room for the menu on whichever side of the trigger it opens. HeroUI's
// popover neither limits its height nor scrolls, so a long list (countries)
// in large text would run off the screen; past this it scrolls instead.
const MAX_HEIGHT_SHARE = 0.5;

/**
 * A HeroUI menu anchored to its trigger: the Android twin of the screens'
 * SwiftUI menus. Picking a row closes it, then calls `onPick`.
 */
export function AppMenu<K extends string>({
	items,
	onPick,
	title,
	children,
	placement = "bottom",
	align = "end",
	width = WIDTH,
	dark,
	isDisabled,
	onHold,
	onOpen,
}: Props<K>) {
	const picker = items.some((i) => i.selected !== undefined);
	const { height } = useWindowDimensions();
	// Inside a layer above the app (the lock's cover), drawn in its host, not on a window.
	const layer = useLayerPortal();
	// Held here so a layer's back can close it: inside a Modal, back never reaches the
	// BackHandler HeroUI's menu listens on.
	const [open, setOpen] = useState(false);
	// biome-ignore lint/plugin/no-manual-memo: in useCloseOnLayerBack's effect deps.
	const close = useCallback(() => {
		setOpen(false);
		onOpen?.(false);
	}, [onOpen]);
	const change = (next: boolean) => {
		setOpen(next);
		onOpen?.(next);
	};
	useCloseOnLayerBack(open, close);
	useClosesOnTap(open, close);
	return (
		<Menu
			isDisabled={isDisabled}
			isOpen={open}
			onOpenChange={(next) => change(next && !onHold)}
		>
			{/* The trigger's own `aria-disabled` outranks the child's accessibilityState. */}
			<Menu.Trigger
				asChild
				isDisabled={isDisabled}
				onLongPress={onHold ? () => change(true) : undefined}
			>
				{children}
			</Menu.Trigger>
			<Menu.Portal
				disableFullWindowOverlay={layer !== null}
				hostName={layer ?? undefined}
			>
				<DarkScope dark={dark}>
					<Menu.Overlay />
					<Menu.Content
						align={align}
						placement={placement}
						presentation="popover"
						width={width}
					>
						{title ? <Menu.Label>{title}</Menu.Label> : null}
						<ScrollView
							bounces={false}
							style={{ maxHeight: height * MAX_HEIGHT_SHARE }}
						>
							{items.map((item) => (
								<Fragment key={item.key}>
									{item.divider ? <Separator className="my-1" /> : null}
									<Menu.Item
										isDisabled={item.disabled}
										isSelected={item.selected}
										onPress={() => onPick(item.key)}
										testID={`menu-item-${item.key}`}
										variant={
											item.danger && !item.disabled ? "danger" : "default"
										}
									>
										{picker ? <Menu.ItemIndicator /> : null}
										<View className="flex-1">
											<Menu.ItemTitle>{item.label}</Menu.ItemTitle>
											{item.description ? (
												<Menu.ItemDescription>
													{item.description}
												</Menu.ItemDescription>
											) : null}
										</View>
									</Menu.Item>
								</Fragment>
							))}
						</ScrollView>
					</Menu.Content>
				</DarkScope>
			</Menu.Portal>
		</Menu>
	);
}

/** The theme's own dark variant over what it wraps, when asked. */
function DarkScope({
	dark,
	children,
}: {
	dark?: boolean;
	children: ReactNode;
}) {
	const { theme } = useUniwind();
	if (!dark) {
		return children;
	}
	const id = findVariant(theme)?.themeId ?? "default";
	return <ScopedTheme theme={themeVariant(id, "dark")}>{children}</ScopedTheme>;
}
