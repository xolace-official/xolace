// PROTOTYPE (#1192) kit page 4 only: a shelf card zooms into the kit page (amber), and a
// long press peeks at the page with the kit's menu (amber, Lantern's photo cards).
import { Link } from "expo-router";
import type { ReactNode } from "react";
import { Alert } from "react-native";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import type { ShelfKit } from "./shelf-fixtures";
import { useShelf } from "./shelf-store";

export function KitLink({
	children,
	kit,
	onAdd,
	onReport,
}: {
	children: ReactNode;
	kit: ShelfKit;
	onAdd: () => void;
	onReport: () => void;
}) {
	const reduced = useEffectiveReducedMotion();
	const { installed } = useShelf();
	const has = installed.includes(kit.id);
	return (
		<Link
			asChild
			href={{ params: { id: kit.id }, pathname: "/kits-prototype-kit" }}
		>
			<Link.Trigger withAppleZoom={!reduced}>{children}</Link.Trigger>
			<Link.Preview />
			<Link.Menu>
				{has ? null : (
					<Link.MenuAction icon="plus.circle" onPress={onAdd}>
						Add to my kits
					</Link.MenuAction>
				)}
				<Link.MenuAction
					icon="square.and.arrow.up"
					onPress={() => Alert.alert("Send a link", "Opens the share sheet.")}
				>
					Send a link
				</Link.MenuAction>
				<Link.MenuAction destructive icon="flag" onPress={onReport}>
					Report
				</Link.MenuAction>
			</Link.Menu>
		</Link>
	);
}
