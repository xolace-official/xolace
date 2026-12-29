import { Platform } from "react-native";
import { CHAT_V1 } from "@/lib/chat-v1";

/**
 * Whether Message previews is on the screen: only where a notification can show the message, or
 * "Name and message" would promise more than it does. Android's come with #1325. The server keeps
 * to the choice everywhere.
 */
export const CHAT_PREVIEWS_OFFERED: boolean = CHAT_V1 && Platform.OS === "ios";
