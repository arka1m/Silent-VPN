"""SILENT VPN SMTP email delivery service for password reset verification OTPs."""

import html
import logging
import smtplib
import ssl
from email.message import EmailMessage

from app.core.config import get_settings

logger = logging.getLogger(__name__)


class EmailDeliveryError(RuntimeError):
    """Raised when SMTP email dispatch fails."""


def build_password_reset_otp_message(
    *,
    sender_email: str,
    recipient_email: str,
    full_name: str,
    otp_code: str,
    expires_minutes: int = 5,
) -> EmailMessage:
    """Builds a SILENT VPN-branded multipart email containing a single-use 6-digit OTP."""
    safe_name = (full_name or "SILENT VPN User").strip()
    escaped_name = html.escape(safe_name)
    escaped_otp = html.escape(otp_code.strip())

    msg = EmailMessage()
    msg["Subject"] = f"SILENT VPN — Password Reset Verification Code ({escaped_otp})"
    msg["From"] = f"SILENT VPN Security <{sender_email}>"
    msg["To"] = recipient_email

    plain_body = (
        f"SILENT VPN — STAY PRIVATE. STAY SILENT.\n"
        f"{'=' * 48}\n\n"
        f"Hello {safe_name},\n\n"
        f"We received a request to reset your SILENT VPN account password "
        f"(this only updates SILENT VPN and never changes your Google Account password).\n\n"
        f"Your 6-digit Password Reset OTP Code:\n"
        f"    {escaped_otp}\n\n"
        f"Important Details:\n"
        f"- This verification code expires in {expires_minutes} minutes.\n"
        f"- It can only be used once and invalidates active sessions after reset.\n\n"
        f"Security Notice:\n"
        f"- Never share this OTP code with anyone. SILENT VPN support will never ask for your OTP or password.\n"
        f"- If you did not request a SILENT VPN password reset, safely ignore this email; your password has not changed.\n"
    )

    html_body = f"""\
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SILENT VPN Password Reset OTP</title>
</head>
<body style="margin:0;padding:24px;background-color:#040706;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#e4e4e7;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background-color:#08120e;border:1px solid #065f46;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:28px 32px 20px;border-bottom:1px solid #064e3b;">
        <div style="font-size:18px;font-weight:800;letter-spacing:0.08em;color:#ffffff;">
          SILENT <span style="color:#00ff88;">VPN</span>
        </div>
        <div style="margin-top:4px;font-size:11px;letter-spacing:0.18em;color:#34d399;text-transform:uppercase;">
          STAY PRIVATE. STAY SILENT.
        </div>
      </td>
    </tr>
    <tr>
      <td style="padding:28px 32px;">
        <h1 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#ffffff;">
          Password Reset Verification OTP
        </h1>
        <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#d4d4d8;">
          Hello {escaped_name}, enter the 6-digit single-use verification code below in SILENT VPN to verify your identity and set a new password.
        </p>
        <div style="margin:24px 0;padding:18px 24px;background-color:#040706;border:1px solid #00ff88;border-radius:14px;text-align:center;">
          <div style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#34d399;margin-bottom:8px;">
            One-Time Verification Code
          </div>
          <div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:34px;font-weight:800;letter-spacing:0.28em;color:#00ff88;">
            {escaped_otp}
          </div>
        </div>
        <p style="margin:0 0 16px;font-size:13px;color:#a1a1aa;">
          This code expires in <strong style="color:#34d399;">{expires_minutes} minutes</strong> and works once.
        </p>
        <div style="margin-top:20px;padding:14px 16px;background-color:#1c1917;border:1px solid #78350f;border-radius:10px;font-size:12px;line-height:1.55;color:#fde68a;">
          <strong>Security Notice:</strong> Never share this OTP with anyone. If you did not request a password reset for your SILENT VPN account, ignore this email and check your active devices.
        </div>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 32px;background-color:#040706;border-top:1px solid #064e3b;font-size:11px;color:#71717a;">
        Automated security email from SILENT VPN Control Plane. Code valid for {expires_minutes} minutes.
      </td>
    </tr>
  </table>
</body>
</html>
"""

    msg.set_content(plain_body)
    msg.add_alternative(html_body, subtype="html")
    return msg


def _dispatch_smtp_message(msg: EmailMessage) -> None:
    settings = get_settings()
    host = settings.smtp_host.strip()
    port = int(settings.smtp_port)
    timeout = int(settings.smtp_timeout_seconds)
    username = settings.smtp_username.strip()
    password = settings.resolved_smtp_password()
    if username and not password:
        raise EmailDeliveryError("SMTP_PASSWORD must be configured when SMTP_USERNAME is set.")

    # Port 465 uses implicit SSL; port 587 uses explicit STARTTLS.
    use_ssl = (port == 465) or (bool(settings.smtp_use_ssl) and port != 587)
    use_tls = bool(settings.smtp_use_tls) and not use_ssl

    try:
        context = ssl.create_default_context()
        if use_ssl:
            with smtplib.SMTP_SSL(host, port, timeout=timeout, context=context) as server:
                if username and password:
                    server.login(username, password)
                server.send_message(msg)
        else:
            with smtplib.SMTP(host, port, timeout=timeout) as server:
                server.ehlo()
                if use_tls:
                    server.starttls(context=context)
                    server.ehlo()
                if username and password:
                    server.login(username, password)
                server.send_message(msg)
    except smtplib.SMTPAuthenticationError as exc:
        logger.warning("SMTP authentication failed (%s)", exc.smtp_code)
        raise EmailDeliveryError(
            "SMTP authentication failed. For Gmail, verify SMTP_USERNAME and use a 16-character Google App Password."
        ) from exc
    except Exception as exc:
        logger.warning("SMTP password reset OTP delivery failed (%s)", exc.__class__.__name__)
        raise EmailDeliveryError(f"SMTP delivery failed: {exc.__class__.__name__}") from exc


def send_password_reset_otp_email(
    *,
    recipient_email: str,
    full_name: str,
    otp_code: str,
    expires_minutes: int = 5,
) -> None:
    """Sends a 6-digit password-reset OTP email via the configured SMTP server with TLS verification."""
    settings = get_settings()
    if not settings.is_smtp_configured():
        raise EmailDeliveryError("SMTP settings are not configured.")

    sender_email = settings.resolved_smtp_from_email()
    msg = build_password_reset_otp_message(
        sender_email=sender_email,
        recipient_email=recipient_email,
        full_name=full_name,
        otp_code=otp_code,
        expires_minutes=expires_minutes,
    )
    _dispatch_smtp_message(msg)
