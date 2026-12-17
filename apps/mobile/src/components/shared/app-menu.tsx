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

/** One row of an `AppMenu`. */
export type AppMenuItem<K extends string> = {
	key: K;
	label: string;
	/** A second line under the label: what it does, or why it's off. */
	description?: string | null;
	disabled?: boolean;
	/** Drawn in the danger colour while it can be picked. */
	danger?: boolean;
	/** The menu's current choice, checked. Give it on every row of a picker. */
	selected?: boolean;
	/** A line above this row. */
	divider?: boolean;
};

type Props<K extends string> = {
	items: readonly AppMenuItem<K>[];
	onPick: (key: K) => void;
	/** A heading over the rows, not pickable. */
	title?: string;
	/**
	 * The trigger: one pressable that takes a ref, measured to anchor the
	 * menu. Its own `onPress` still runs, after the menu opens.
	 */
	children: ReactElement;
	placement?: "top" | "bottom";
	align?: "start" | "center" | "end";
	width?: number;
	/** Drawn in the theme's dark variant, over a dark surface (the player). */
	dark?: boolean;
	isDisabled?: boolean;
};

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
}: Props<K>) {
	const picker = items.some((i) => i.selected !== undefined);
	const { height } = useWindowDimensions();
	// Inside a layer above the app (the lock's cover), drawn in its host, not on a window.
	const layer = useLayerPortal();
	// Held here so a layer's back can close it: inside a Modal, back never reaches the
	// BackHandler HeroUI's menu listens on.
	const [open, setOpen] = useState(false);
	const close = useCallback(() => setOpen(false), []);
	useCloseOnLayerBack(open, close);
	return (
		<Menu isDisabled={isDisabled} isOpen={open} onOpenChange={setOpen}>
			{/* The trigger's own `aria-disabled` outranks the child's accessibilityState. */}
			<Menu.Trigger asChild isDisabled={isDisabled}>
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
