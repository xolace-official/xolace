import type { Widget } from "expo-widgets";
import type { QuickActionPayload } from "./quick-action-payload";

/**
 * Platforms without the quick-action widget: Android (iOS only for now) and
 * web. iOS resolves `quick-action-widget.ios.tsx`, which creates the widget.
 */
const quickActionWidget: Widget<QuickActionPayload> | null = null;
export default quickActionWidget;
