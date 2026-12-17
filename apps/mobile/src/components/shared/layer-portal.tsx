import { PortalHost } from "heroui-native";
import { createContext, type ReactNode, use } from "react";

const LayerPortalContext = createContext<string | null>(null);

/**
 * A layer drawn above the app's own window (the app lock's cover) with its own portal
 * host. HeroUI's root host sits beneath such a layer: on Android it's in the activity's
 * window, under the cover's Modal window. A menu opened inside the layer portals here
 * instead (`AppMenu`), drawn in place with no window of its own, so it shows on the layer.
 */
export function LayerPortal({
	name,
	children,
}: {
	name: string;
	children: ReactNode;
}) {
	return (
		<LayerPortalContext value={name}>
			{children}
			<PortalHost name={name} />
		</LayerPortalContext>
	);
}

/** The host of the layer this is drawn in, or null in the app's own window. */
export const useLayerPortal = () => use(LayerPortalContext);
