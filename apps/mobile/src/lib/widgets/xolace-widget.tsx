import type { Widget } from "expo-widgets";
import type { WidgetPayload } from "./payload";

/**
 * Platforms without widgets (web). iOS and Android resolve
 * `xolace-widget.ios.tsx` / `.android.tsx`, which create the real widget.
 */
const xolaceWidget: Widget<WidgetPayload> | null = null;
export default xolaceWidget;
