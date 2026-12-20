import { pushSwitch } from "../lib/notificationPrefs";

export const { getPush, setPush } = pushSwitch("letters");
