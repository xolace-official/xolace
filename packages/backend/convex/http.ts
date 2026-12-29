import { httpRouter } from "convex/server";
import { chatCompletions } from "./ai/talk/chatCompletions";
import {
	PUSH_PREVIEW_PATH,
	PUSH_REPLY_PATH,
	pushPreview,
	pushReply,
} from "./chat/pushRoutes";
import { PACKS_WEBHOOK_PATH, packWebhook } from "./credits/packs";
import { GIFT_LOOKUP_PATH, giftLookup } from "./gifts/lookup";
import { KIT_PAGE_PATH, kitWebPage } from "./kits/webPage";
import { KIT_REPORT_PATH, kitWebReport } from "./kits/webReport";
import { lanternPreview, PREVIEW_PATH } from "./library/preview";
import {
	EMAIL_LINK_PATH_PREFIX,
	openAppFromEmail,
} from "./outreach/email/appLinks";
import { EMAIL_LOGO_PATH, emailLogo } from "./outreach/email/logo";
import { RESEND_WEBHOOK_PATH, resendWebhook } from "./outreach/email/webhook";
import { APP_LINK_PATH_PREFIX, openApp } from "./outreach/telegram/appLinks";
import { TELEGRAM_WEBHOOK_PATH } from "./outreach/telegram/botApi";
import { telegramWebhook } from "./outreach/telegram/webhook";
import { revenuecat } from "./revenuecat";
import { streamEvents } from "./streamWebhook";
import { postCallWebhook } from "./talk/provider";

const http = httpRouter();

http.route({
	handler: streamEvents,
	method: "POST",
	path: "/webhooks/stream",
});

http.route({
	handler: chatCompletions,
	method: "POST",
	path: "/v1/chat/completions",
});

// A phone's push code, which can't sign in: a notification's words, and a reply to it.
http.route({
	handler: pushPreview,
	method: "POST",
	path: PUSH_PREVIEW_PATH,
});

http.route({
	handler: pushReply,
	method: "POST",
	path: PUSH_REPLY_PATH,
});

http.route({
	handler: postCallWebhook,
	method: "POST",
	path: "/webhooks/elevenlabs",
});

http.route({
	handler: telegramWebhook,
	method: "POST",
	path: TELEGRAM_WEBHOOK_PATH,
});

// The bot's "Open Xolace" and "Support resources" buttons: a redirect into the
// app's scheme, which Telegram's URL buttons can't open directly.
http.route({
	handler: openApp,
	method: "GET",
	pathPrefix: APP_LINK_PATH_PREFIX,
});

// Links in an email: the same redirect into the app's scheme, which mail
// clients won't open themselves.
http.route({
	handler: openAppFromEmail,
	method: "GET",
	pathPrefix: EMAIL_LINK_PATH_PREFIX,
});

http.route({
	handler: emailLogo,
	method: "GET",
	path: EMAIL_LOGO_PATH,
});

// Resend's delivery events. The component verifies the Svix signature against
// RESEND_WEBHOOK_SECRET.
http.route({
	handler: resendWebhook,
	method: "POST",
	path: RESEND_WEBHOOK_PATH,
});

http.route({
	handler: lanternPreview,
	method: "GET",
	path: PREVIEW_PATH,
});

http.route({
	handler: kitWebPage,
	method: "GET",
	path: KIT_PAGE_PATH,
});

http.route({
	handler: kitWebReport,
	method: "POST",
	path: KIT_REPORT_PATH,
});

http.route({
	handler: giftLookup,
	method: "POST",
	path: GIFT_LOOKUP_PATH,
});

http.route({
	handler: packWebhook,
	method: "POST",
	path: PACKS_WEBHOOK_PATH,
});

// Mounts POST /webhooks/revenuecat — the component verifies the Authorization
// header against REVENUECAT_WEBHOOK_AUTH.
revenuecat.registerRoutes(http);

export default http;
