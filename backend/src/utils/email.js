// Email delivery helper (Tasks 2.3, 2.5, 2.7).
// Sends real emails via Resend when RESEND_API_KEY is configured; otherwise
// logs the full message and action link to the server console for local dev.

const RESEND_API_URL = "https://api.resend.com/emails";

const getAppOrigin = () => {
    const origins = (process.env.CLIENT_ORIGIN || "http://localhost:5173")
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean);
    return origins[0] || "http://localhost:5173";
};

const escapeHtml = (value = "") =>
    String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");

export const buildVerifyEmailUrl = (token) =>
    `${getAppOrigin()}/verify-email?token=${encodeURIComponent(token)}`;

export const buildResetPasswordUrl = (token) =>
    `${getAppOrigin()}/reset-password?token=${encodeURIComponent(token)}`;

export const buildForgotPasswordUrl = () =>
    `${getAppOrigin()}/forgot-password`;

export const sendEmail = async ({ to, subject, text, html }) => {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM || "LoopTalk <onboarding@resend.dev>";

    if (!apiKey) {
        console.log(`\n[LoopTalk Email - Dev Fallback] To: ${to}\nSubject: ${subject}\n${text}\n`);
        return { delivered: false, fallback: true };
    }

    const response = await fetch(RESEND_API_URL, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            from,
            to: Array.isArray(to) ? to : [to],
            subject,
            text,
            html,
        }),
    });

    if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new Error(`Resend API error (${response.status}): ${body}`);
    }

    return { delivered: true, fallback: false };
};

export const sendVerificationEmail = async ({ to, name, verifyUrl }) => {
    const safeName = escapeHtml(name || "there");
    const safeUrl = escapeHtml(verifyUrl);
    const subject = "Verify your LoopTalk email";

    const text = [
        `Hi ${name || "there"},`,
        "",
        "Please verify your email address for LoopTalk by opening this link:",
        verifyUrl,
        "",
        "This link expires in 24 hours.",
        "If you didn't create a LoopTalk account, you can safely ignore this email.",
    ].join("\n");

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #0f172a;">
        <h2 style="margin: 0 0 16px; color: #059669;">LoopTalk</h2>
        <p style="margin: 0 0 12px;">Hi ${safeName},</p>
        <p style="margin: 0 0 20px; line-height: 1.5;">
          Please verify your email address for LoopTalk by clicking the button below:
        </p>
        <p style="margin: 0 0 24px;">
          <a href="${safeUrl}" style="display: inline-block; background-color: #059669; color: #ffffff; text-decoration: none; font-weight: 600; padding: 12px 24px; border-radius: 8px;">
            Verify email address
          </a>
        </p>
        <p style="margin: 0 0 8px; font-size: 13px; color: #475569;">
          Or copy and paste this link into your browser:
        </p>
        <p style="margin: 0 0 20px; font-size: 13px; word-break: break-all; color: #0f172a;">
          ${safeUrl}
        </p>
        <p style="margin: 0; font-size: 12px; color: #64748b;">
          This link expires in 24 hours. If you didn't create a LoopTalk account, you can safely ignore this email.
        </p>
      </div>
    `.trim();

    return sendEmail({ to, subject, text, html });
};

export const sendPasswordResetEmail = async ({ to, name, resetUrl }) => {
    const safeName = escapeHtml(name || "there");
    const safeUrl = escapeHtml(resetUrl);
    const subject = "Reset your LoopTalk password";

    const text = [
        `Hi ${name || "there"},`,
        "",
        "We received a request to reset your LoopTalk password. Open this link to set a new password:",
        resetUrl,
        "",
        "This link expires in 30 minutes and can only be used once.",
        "If you didn't request a password reset, you can safely ignore this email.",
    ].join("\n");

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #0f172a;">
        <h2 style="margin: 0 0 16px; color: #059669;">LoopTalk</h2>
        <p style="margin: 0 0 12px;">Hi ${safeName},</p>
        <p style="margin: 0 0 20px; line-height: 1.5;">
          We received a request to reset your LoopTalk password. Click the button below to choose a new password:
        </p>
        <p style="margin: 0 0 24px;">
          <a href="${safeUrl}" style="display: inline-block; background-color: #059669; color: #ffffff; text-decoration: none; font-weight: 600; padding: 12px 24px; border-radius: 8px;">
            Reset password
          </a>
        </p>
        <p style="margin: 0 0 8px; font-size: 13px; color: #475569;">
          Or copy and paste this link into your browser:
        </p>
        <p style="margin: 0 0 20px; font-size: 13px; word-break: break-all; color: #0f172a;">
          ${safeUrl}
        </p>
        <p style="margin: 0; font-size: 12px; color: #64748b;">
          This link expires in 30 minutes and can only be used once. If you didn't request this, you can safely ignore this email.
        </p>
      </div>
    `.trim();

    return sendEmail({ to, subject, text, html });
};

export const sendPasswordChangedEmail = async ({ to, name }) => {
    const safeName = escapeHtml(name || "there");
    const forgotUrl = buildForgotPasswordUrl();
    const safeForgotUrl = escapeHtml(forgotUrl);
    const subject = "Your password was changed";

    const text = [
        `Hi ${name || "there"},`,
        "",
        "Your LoopTalk password was just changed.",
        "",
        "If this wasn't you, reset your password immediately:",
        forgotUrl,
    ].join("\n");

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #0f172a;">
        <h2 style="margin: 0 0 16px; color: #059669;">LoopTalk</h2>
        <p style="margin: 0 0 12px;">Hi ${safeName},</p>
        <p style="margin: 0 0 16px; line-height: 1.5;">
          Your LoopTalk password was just changed.
        </p>
        <p style="margin: 0 0 20px; line-height: 1.5; color: #334155;">
          If this wasn't you, reset your password right away:
        </p>
        <p style="margin: 0 0 24px;">
          <a href="${safeForgotUrl}" style="display: inline-block; background-color: #dc2626; color: #ffffff; text-decoration: none; font-weight: 600; padding: 12px 24px; border-radius: 8px;">
            Reset your password
          </a>
        </p>
        <p style="margin: 0; font-size: 12px; color: #64748b;">
          If you made this change, you can safely ignore this email.
        </p>
      </div>
    `.trim();

    return sendEmail({ to, subject, text, html });
};
