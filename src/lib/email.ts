import nodemailer from "nodemailer";
import { getAppUrl, getGmailConfig } from "./env";
import type { ChangeRequestTypeValue, DiffEntry, DuplicateWarning } from "./types";
import { escapeHtml, formatRequestTypeLabel } from "./utils";

export interface ApprovalEmailInput {
  requestId: string;
  requestType: ChangeRequestTypeValue;
  submitterName: string;
  submitterEmail?: string | null;
  submitterRelation?: string | null;
  submitterNote?: string | null;
  affectedBranch: string;
  diffSummary: DiffEntry[];
  duplicateWarnings?: DuplicateWarning[] | null;
  rawApproveToken: string;
  rawRejectToken: string;
  expiresAt: Date;
}

export function buildApprovalEmailContent(input: ApprovalEmailInput) {
  const appUrl = getAppUrl();
  const approveUrl = `${appUrl}/review-action?token=${encodeURIComponent(
    input.rawApproveToken
  )}&decision=approve`;
  const rejectUrl = `${appUrl}/review-action?token=${encodeURIComponent(
    input.rawRejectToken
  )}&decision=reject`;
  const dashboardUrl = `${appUrl}/admin`;
  const typeLabel = formatRequestTypeLabel(input.requestType);
  const expiresLabel = input.expiresAt.toUTCString();

  const rowsHtml = input.diffSummary
    .map(
      (d) => `
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid #E2D1B2;font-weight:600;color:#172A24;vertical-align:top;width:28%;">${escapeHtml(d.label)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #E2D1B2;color:#6B7280;vertical-align:top;width:36%;background:#FAF7F0;">${escapeHtml(d.before)}</td>
        <td style="padding:10px 12px;border-bottom:1px solid #E2D1B2;color:#1F3A31;font-weight:600;vertical-align:top;width:36%;background:#EEF6F1;">${escapeHtml(d.after)}</td>
      </tr>`
    )
    .join("");

  const warningsHtml =
    input.duplicateWarnings && input.duplicateWarnings.length > 0
      ? `
      <div style="margin:20px 0;padding:14px 16px;background:#FFF7ED;border:1px solid #FDBA74;border-radius:8px;">
        <div style="font-weight:700;color:#9A3412;margin-bottom:6px;">Possible Duplicate / Conflict Alert</div>
        <ul style="margin:0;padding-left:18px;color:#7C2D12;font-size:13px;line-height:1.5;">
          ${input.duplicateWarnings.map((w) => `<li>${escapeHtml(w.reason)}</li>`).join("")}
        </ul>
      </div>`
      : "";

  const subject = `[Our Family Tree] Approval Required: ${typeLabel} — by ${input.submitterName}`;

  const html = `
<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px;background:#F8F3E8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#172A24;">
  <div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E2D1B2;border-radius:14px;overflow:hidden;box-shadow:0 6px 24px rgba(23,42,36,0.08);">
    <div style="background:#172A24;padding:24px 28px;border-bottom:4px solid #B8903D;">
      <div style="font-size:11px;letter-spacing:1.8px;text-transform:uppercase;color:#D5B163;font-weight:700;">Our Family Tree · Approval Request</div>
      <h1 style="margin:8px 0 0;font-family:Georgia,serif;font-size:24px;color:#FDFBF7;font-weight:600;">${escapeHtml(typeLabel)}</h1>
    </div>

    <div style="padding:24px 28px;">
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#374151;">
        A family member has submitted a suggested change. <strong>It is currently saved as Pending and is NOT visible on the live website</strong> until you approve it.
      </p>

      <table role="presentation" style="width:100%;border-collapse:collapse;background:#FDFBF7;border:1px solid #E2D1B2;border-radius:8px;margin-bottom:20px;">
        <tr>
          <td style="padding:10px 14px;font-size:13px;color:#6B7280;width:34%;border-bottom:1px solid #EFE5D1;">Submitted By</td>
          <td style="padding:10px 14px;font-size:13px;color:#172A24;font-weight:600;border-bottom:1px solid #EFE5D1;">
            ${escapeHtml(input.submitterName)}${input.submitterRelation ? ` (${escapeHtml(input.submitterRelation)})` : ""}
          </td>
        </tr>
        ${
          input.submitterEmail
            ? `<tr>
                <td style="padding:10px 14px;font-size:13px;color:#6B7280;border-bottom:1px solid #EFE5D1;">Contact Email</td>
                <td style="padding:10px 14px;font-size:13px;color:#172A24;border-bottom:1px solid #EFE5D1;">${escapeHtml(input.submitterEmail)}</td>
              </tr>`
            : ""
        }
        <tr>
          <td style="padding:10px 14px;font-size:13px;color:#6B7280;border-bottom:1px solid #EFE5D1;">Affected Branch</td>
          <td style="padding:10px 14px;font-size:13px;color:#1F3A31;font-weight:600;border-bottom:1px solid #EFE5D1;">${escapeHtml(input.affectedBranch)}</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;font-size:13px;color:#6B7280;">Request ID</td>
          <td style="padding:10px 14px;font-size:12px;color:#6B7280;font-family:monospace;">${escapeHtml(input.requestId)}</td>
        </tr>
      </table>

      ${
        input.submitterNote
          ? `<div style="margin-bottom:20px;padding:12px 16px;background:#F8F3E8;border-left:3px solid #B8903D;font-size:13px;color:#374151;">
              <strong>Submitter Note:</strong> ${escapeHtml(input.submitterNote)}
            </div>`
          : ""
      }

      ${warningsHtml}

      <div style="font-size:12px;letter-spacing:1.2px;text-transform:uppercase;color:#6B7280;font-weight:700;margin:20px 0 8px;">Existing vs. Proposed Changes</div>
      <table role="presentation" style="width:100%;border-collapse:collapse;border:1px solid #E2D1B2;font-size:13px;">
        <thead>
          <tr style="background:#EFE5D1;color:#172A24;">
            <th style="text-align:left;padding:9px 12px;">Field</th>
            <th style="text-align:left;padding:9px 12px;">Existing Info</th>
            <th style="text-align:left;padding:9px 12px;">Proposed Update</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || `<tr><td colspan="3" style="padding:12px;color:#6B7280;">No field differences recorded.</td></tr>`}
        </tbody>
      </table>

      <div style="margin:28px 0 18px;text-align:center;">
        <a href="${escapeHtml(approveUrl)}" style="display:inline-block;padding:13px 28px;margin:6px 8px;background:#1F5C43;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:14px;border-radius:8px;">✓ Approve Change</a>
        <a href="${escapeHtml(rejectUrl)}" style="display:inline-block;padding:13px 28px;margin:6px 8px;background:#9B2C2C;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:14px;border-radius:8px;">✕ Reject Change</a>
      </div>

      <p style="margin:0 0 12px;text-align:center;font-size:12px;color:#6B7280;">
        Clicking Approve or Reject opens a quick confirmation screen so automated email scanners cannot accidentally modify your family tree.
      </p>

      <div style="text-align:center;margin-top:16px;padding-top:16px;border-top:1px solid #EFE5D1;">
        <a href="${escapeHtml(dashboardUrl)}" style="font-size:13px;color:#284B3F;font-weight:600;text-decoration:underline;">Open Admin Dashboard</a>
        <div style="margin-top:8px;font-size:11px;color:#9CA3AF;">Secure approval links expire on ${escapeHtml(expiresLabel)}.</div>
      </div>
    </div>
  </div>
</body>
</html>`;

  const textLines = [
    `OUR FAMILY TREE — APPROVAL REQUEST`,
    `Request Type: ${typeLabel}`,
    `Submitted By: ${input.submitterName}${input.submitterRelation ? ` (${input.submitterRelation})` : ""}`,
    input.submitterEmail ? `Contact Email: ${input.submitterEmail}` : "",
    `Affected Branch: ${input.affectedBranch}`,
    input.submitterNote ? `Note: ${input.submitterNote}` : "",
    `Request ID: ${input.requestId}`,
    ``,
    `PROPOSED CHANGES:`,
    ...input.diffSummary.map((d) => `- ${d.label}: "${d.before}" -> "${d.after}"`),
    ``,
    `Approve: ${approveUrl}`,
    `Reject: ${rejectUrl}`,
    `Admin Dashboard: ${dashboardUrl}`,
    ``,
    `Links expire on ${expiresLabel}.`,
  ].filter(Boolean);

  return { subject, html, text: textLines.join("\n"), approveUrl, rejectUrl };
}

export async function sendApprovalNotificationEmail(input: ApprovalEmailInput): Promise<{
  status: "SENT" | "FAILED" | "NOT_CONFIGURED";
  error?: string;
}> {
  const gmail = getGmailConfig();
  if (!gmail.configured) {
    return {
      status: "NOT_CONFIGURED",
      error:
        "Gmail SMTP credentials (GMAIL_USER / GMAIL_APP_PASSWORD) are not configured yet. The request is safely saved in the Admin Dashboard Pending queue.",
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: gmail.user,
        pass: gmail.appPassword,
      },
    });

    const content = buildApprovalEmailContent(input);

    await transporter.sendMail({
      from: `"${gmail.fromName}" <${gmail.user}>`,
      to: gmail.recipient,
      replyTo: input.submitterEmail || undefined,
      subject: content.subject,
      html: content.html,
      text: content.text,
    });

    return { status: "SENT" };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown email delivery error.";
    console.error("Failed to send approval notification email:", message);
    return { status: "FAILED", error: message };
  }
}
