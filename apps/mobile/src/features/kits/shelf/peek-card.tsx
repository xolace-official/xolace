import { Link } from "expo-router";
import type { ReactNode } from "react";
import { View } from "react-native";
import { KindStrip } from "@/components/support-kit/kind-strip";
import { KitCard, type RailCardProps } from "@/components/support-kit/kit-card";
import type { KitCard as Card } from "@/components/support-kit/support-kit-model";
import { canAppleZoom } from "@/lib/apple-zoom";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { KitRow } from "../mine/kit-row";
import { KIT_REPORTING } from "../report/copy";
import { KIT_SHARE } from "../share/copy";
import { KIT_SHELF } from "./copy";
import { usePeek } from "./kit-peek-data";

/**
 * A kit on the shelf: a tap zooms it into its page, a long press peeks at the
 * page with its menu (#1192). On Android, and with reduced motion for the zoom,
 * a plain push.
 */
function PeekLink({ children, kit }: { children: ReactNode; kit: Card }) {
	const reduced = useEffectiveReducedMotion();
	const { actions, state } = usePeek();
	return (
		// One child in its rail or list: the link renders siblings a `gap` would count.
		<View>
			<Link
				asChild
				href={{ params: { kitId: kit.id }, pathname: "/kits/[kitId]" }}
			>
				<Link.Trigger withAppleZoom={!reduced && canAppleZoom()}>
					{children}
				</Link.Trigger>
				<Link.Preview />
				<Link.Menu>
					{state.has(kit.id) ? null : (
						<Link.MenuAction
							icon="plus.circle"
							onPress={() => actions.add(kit.id)}
						>
							{KIT_SHELF.peek.add}
						</Link.MenuAction>
					)}
					<Link.MenuAction
						icon="square.and.arrow.up"
						onPress={() => actions.sendLink(kit.id)}
					>
						{KIT_SHARE.send}
					</Link.MenuAction>
					{state.made(kit.id) ? null : (
						<Link.MenuAction
							destructive
							icon="flag"
							onPress={() => actions.report(kit.id)}
						>
							{KIT_REPORTING.menu}
						</Link.MenuAction>
					)}
				</Link.Menu>
			</Link>
		</View>
	);
}

export function PeekCard(props: RailCardProps) {
	return (
		<PeekLink kit={props.kit}>
			<KitCard {...props} />
		</PeekLink>
	);
}

export function PeekRow({ kit, testID }: { kit: Card; testID?: string }) {
	return (
		<PeekLink kit={kit}>
			<KitRow kit={kit} testID={testID}>
				<KindStrip kinds={kit.itemKinds} />
			</KitRow>
		</PeekLink>
	);
}
