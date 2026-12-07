/**
 * Every built email template, keyed by its kind (`EMAIL_KINDS` in @contracts).
 * Each TX block adds its templates here — one line per kind — plus a fixture in
 * `fixtures.ts`, which feeds the tests and the Storybook gallery.
 *
 * A queued email renders from its payload alone: never read the clock in a
 * template (put every printed time in the payload). A retry with a different
 * body reuses the Idempotency-Key and Resend refuses it (409, row failed); a
 * copy change deployed while a row waits to retry does the same.
 *
 * The renderer flattens and caps every string, but a name written into a
 * sentence or paragraph only gets the paragraph cap. Templates pass every
 * user-typed name through `singleLine(name, TEXT_LIMITS.name)` before placing it.
 */

import type { EmailKind } from "../../contracts/vocabularies.ts";
import type { EmailDoc } from "../blocks.ts";
import { type RenderedEmail, type RenderOptions, renderEmail } from "../render.ts";
import { type AccountDeletedData, accountDeletedEmail } from "./account-deleted.ts";
import { type AuthCodeData, authCodeEmail } from "./auth-code.ts";
import {
  type BookingEmailData,
  bookingGuestAddedEmail,
  bookingGuestCancelledEmail,
  bookingGuestConfirmedEmail,
  bookingGuestHostCancelledEmail,
  bookingGuestReminderEmail,
  bookingHostGuestCancelledEmail,
  bookingHostNewEmail,
} from "./booking.ts";
import { type ChatWaitingData, chatWaitingEmail } from "./chat-waiting.ts";
import { type OpsAlertData, opsAlertEmail } from "./ops-alert.ts";
import {
  type TrialEndedData,
  type TrialEndingData,
  trialEndedEmail,
  trialEndingEmail,
  type WelcomeData,
  welcomeEmail,
} from "./trial.ts";
import { type WaitlistInviteData, waitlistInviteEmail } from "./waitlist-invite.ts";
import {
  type WorkspaceInviteData,
  type WorkspaceOwnerData,
  type WorkspaceRemovedData,
  workspaceInviteEmail,
  workspaceOwnerEmail,
  workspaceRemovedEmail,
} from "./workspace.ts";

export { type AccountDeletedData, accountDeletedEmail } from "./account-deleted.ts";
export { AUTH_CODE_VALID_MINUTES } from "./auth-code.ts";
export { EMAIL_RUNBOOK_URL, OPS_ALERT_RECIPIENT, type OpsAlertData, parseOpsAlertPayload } from "./ops-alert.ts";
export { BOOKING_QUEUED, BOOKING_SETTINGS_URL, type BookingEmailData, parseBookingPayload } from "./booking.ts";
export { type ChatWaitingData, parseChatWaitingPayload } from "./chat-waiting.ts";
export {
  MAC_DOWNLOAD_URL,
  parseWaitlistInvitePayload,
  type WaitlistInviteData,
} from "./waitlist-invite.ts";
export {
  parseWorkspaceInvitePayload,
  parseWorkspaceOwnerPayload,
  parseWorkspaceRemovedPayload,
  WORKSPACE_QUEUED,
  WORKSPACE_SETTINGS_URL,
  type WorkspaceInviteData,
  type WorkspaceOwnerData,
  type WorkspaceRemovedData,
} from "./workspace.ts";
export {
  BILLING_SETTINGS_URL,
  parseTrialEndedPayload,
  parseTrialEndingPayload,
  parseWelcomePayload,
  TRIAL_QUEUED,
  TRIAL_SETTINGS_URL,
  type TrialEndedData,
  type TrialEndingData,
  type WelcomeData,
} from "./trial.ts";
export {
  type AuthConfirmCodeData,
  type AuthInviteData,
  authConfirmCodeEmail,
  authInviteEmail,
} from "./auth-variants.ts";

export interface EmailTemplateData {
  auth_code: AuthCodeData;
  account_deleted: AccountDeletedData;
  waitlist_invite: WaitlistInviteData;
  ops_alert: OpsAlertData;
  booking_guest_confirmed: BookingEmailData;
  booking_guest_added: BookingEmailData;
  booking_host_new: BookingEmailData;
  booking_host_guest_cancelled: BookingEmailData;
  booking_guest_cancelled: BookingEmailData;
  booking_guest_host_cancelled: BookingEmailData;
  booking_guest_reminder: BookingEmailData;
  workspace_invite: WorkspaceInviteData;
  workspace_owner: WorkspaceOwnerData;
  workspace_removed: WorkspaceRemovedData;
  welcome: WelcomeData;
  trial_ending: TrialEndingData;
  trial_ended: TrialEndedData;
  chat_waiting: ChatWaitingData;
}

export type BuiltEmailKind = keyof EmailTemplateData & EmailKind;

export const EMAIL_TEMPLATES: { [K in BuiltEmailKind]: (data: EmailTemplateData[K]) => EmailDoc } = {
  auth_code: authCodeEmail,
  account_deleted: accountDeletedEmail,
  waitlist_invite: waitlistInviteEmail,
  ops_alert: opsAlertEmail,
  booking_guest_confirmed: bookingGuestConfirmedEmail,
  booking_guest_added: bookingGuestAddedEmail,
  booking_host_new: bookingHostNewEmail,
  booking_host_guest_cancelled: bookingHostGuestCancelledEmail,
  booking_guest_cancelled: bookingGuestCancelledEmail,
  booking_guest_host_cancelled: bookingGuestHostCancelledEmail,
  booking_guest_reminder: bookingGuestReminderEmail,
  workspace_invite: workspaceInviteEmail,
  workspace_owner: workspaceOwnerEmail,
  workspace_removed: workspaceRemovedEmail,
  welcome: welcomeEmail,
  trial_ending: trialEndingEmail,
  trial_ended: trialEndedEmail,
  chat_waiting: chatWaitingEmail,
};

export const BUILT_EMAIL_KINDS = Object.keys(EMAIL_TEMPLATES) as BuiltEmailKind[];

/** The doc one template builds. Generic, so a loop over every kind type-checks. */
export function templateDoc<K extends BuiltEmailKind>(kind: K, data: EmailTemplateData[K]): EmailDoc {
  return EMAIL_TEMPLATES[kind](data);
}

export function renderTemplate<K extends BuiltEmailKind>(
  kind: K,
  data: EmailTemplateData[K],
  options?: RenderOptions,
): RenderedEmail {
  return renderEmail(EMAIL_TEMPLATES[kind](data), options);
}
