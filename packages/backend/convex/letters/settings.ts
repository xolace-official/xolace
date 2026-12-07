/**
 * The letters push switch, kept in `preferences.notifications.letters` (a
 * notification preference like `chat`; absent = on) and read and written here
 * so S20's seam keeps its shape.
 */
import { pushSwitch } from "../lib/notificationPrefs";

export const { getPush, setPush } = pushSwitch("letters");
