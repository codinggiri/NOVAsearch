import os
import json
import smtplib
import urllib.request
from email.message import EmailMessage
from datetime import datetime, timezone, timedelta

SMTP_HOST = os.getenv("SMTP_HOST", "smtp.gmail.com")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "").strip()
SMTP_PASS = os.getenv("SMTP_PASS", "").strip()
BREVO_API_KEY = os.getenv("BREVO_API_KEY", "").strip()
SENDER_EMAIL = os.getenv("SENDER_EMAIL", SMTP_USER or "alerts@novasearch.local")

IST = timezone(timedelta(hours=5, minutes=30))


def send_phishing_alert(to_email: str, query: str, url: str, risk_percent: float) -> dict:
    """
    Triggers a security alert webhook/email when a DANGER URL is detected.
    Supports Brevo API or Gmail SMTP via env vars; otherwise logs cleanly.
    """
    if not to_email:
        return {"sent": False, "mode": "skipped", "reason": "No user email provided"}

    detected_at = datetime.now(IST).strftime("%d %b %Y, %I:%M:%S %p IST")
    subject = f"🚨 NovaSearch Shield Alert: High-Risk URL Detected ({risk_percent}%)"

    # Plain-text fallback
    text_body = (
        f"NovaSearch Shield flagged a high-risk phishing URL.\n\n"
        f"Flagged URL: {url}\n"
        f"Search Query: {query}\n"
        f"XGBoost Risk Score: {risk_percent}% (DANGER)\n"
        f"Detected At: {detected_at}\n\n"
        f"Please avoid opening this link."
    )

    # Professional HTML card
    html_body = f"""
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;max-width:560px;margin:0 auto;background:#0f172a;color:#f8fafc;border-radius:12px;overflow:hidden;border:1px solid #334155;">
      <div style="background:linear-gradient(135deg,#0ea5e9,#0284c7);padding:18px 24px;">
        <h2 style="margin:0;font-size:18px;color:#ffffff;">NovaSearch Shield — Security Alert</h2>
        <p style="margin:4px 0 0;font-size:12px;color:#e0f2fe;">Automated Threat Detection System</p>
      </div>
      <div style="padding:24px;">
        <p style="margin:0 0 16px;font-size:14px;color:#cbd5e1;line-height:1.5;">
          A high-risk URL was flagged by the real-time XGBoost threat classifier during your session. If you did not open it, no further action is needed.
        </p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;background:#1e293b;border-radius:8px;overflow:hidden;">
          <tr>
            <td style="padding:10px 14px;color:#94a3b8;border-bottom:1px solid #334155;width:130px;">Flagged URL</td>
            <td style="padding:10px 14px;color:#f87171;border-bottom:1px solid #334155;word-break:break-all;">{url}</td>
          </tr>
          <tr>
            <td style="padding:10px 14px;color:#94a3b8;border-bottom:1px solid #334155;">Search Query</td>
            <td style="padding:10px 14px;color:#f1f5f9;border-bottom:1px solid #334155;">{query}</td>
          </tr>
          <tr>
            <td style="padding:10px 14px;color:#94a3b8;border-bottom:1px solid #334155;">Risk Score</td>
            <td style="padding:10px 14px;color:#fbbf24;font-weight:700;border-bottom:1px solid #334155;">{risk_percent}% (DANGER)</td>
          </tr>
          <tr>
            <td style="padding:10px 14px;color:#94a3b8;">Detected At</td>
            <td style="padding:10px 14px;color:#f1f5f9;">{detected_at}</td>
          </tr>
        </table>
        <p style="margin:18px 0 0;font-size:11.5px;color:#64748b;">
          Sent automatically by NovaSearch AI Security • Protected by XGBoost ML
        </p>
      </div>
    </div>
    """

    # Option 1: Brevo API webhook
    if BREVO_API_KEY:
        try:
            payload = json.dumps({
                "sender": {"name": "NovaSearch AI", "email": SENDER_EMAIL},
                "to": [{"email": to_email}],
                "subject": subject,
                "textContent": text_body,
                "htmlContent": html_body,
            }).encode("utf-8")
            req = urllib.request.Request(
                "https://api.brevo.com/v3/smtp/email",
                data=payload,
                headers={
                    "accept": "application/json",
                    "api-key": BREVO_API_KEY,
                    "content-type": "application/json",
                },
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=10) as resp:
                return {"sent": True, "mode": "brevo-webhook", "status": resp.status}
        except Exception as e:
            return {"sent": False, "mode": "brevo-webhook", "error": str(e)}

    # Option 2: Standard SMTP (e.g. Gmail App Password)
    if SMTP_USER and SMTP_PASS:
        try:
            msg = EmailMessage()
            msg["Subject"] = subject
            msg["From"] = SENDER_EMAIL
            msg["To"] = to_email
            msg.set_content(text_body)
            msg.add_alternative(html_body, subtype="html")
            with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=10) as server:
                server.starttls()
                server.login(SMTP_USER, SMTP_PASS)
                server.send_message(msg)
            return {"sent": True, "mode": "smtp", "to": to_email}
        except Exception as e:
            return {"sent": False, "mode": "smtp", "error": str(e)}

    # Fallback: Log cleanly in Docker logs if no mail credentials are configured
    print(f"[WEBHOOK ALERT] To={to_email} | Query={query} | URL={url} | Risk={risk_percent}% | Time={detected_at}")
    return {"sent": True, "mode": "log-only", "to": to_email}