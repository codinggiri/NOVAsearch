import os
import json
import time
import smtplib
import redis  # type: ignore
from email.message import EmailMessage
from datetime import datetime, timezone, timedelta
import threading
from http.server import HTTPServer, BaseHTTPRequestHandler

REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379/0")
QUEUE_NAME = "novasearch:jobs"

SMTP_HOST = os.getenv("SMTP_HOST", "smtp.gmail.com")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "").strip()
SMTP_PASS = os.getenv("SMTP_PASS", "").strip()
SENDER_EMAIL = os.getenv("SENDER_EMAIL", SMTP_USER or "alerts@novasearch.local")

IST = timezone(timedelta(hours=5, minutes=30))
r = redis.from_url(
    REDIS_URL,
    decode_responses=True,
    socket_timeout=None,
    socket_connect_timeout=10,
    socket_keepalive=True,
    retry_on_timeout=True
)


def send_alert_email(to_email: str, query: str, url: str, risk_percent: float):
    if not to_email or not SMTP_USER or not SMTP_PASS:
        print(f"[WORKER] Missing email or SMTP credentials. Logged only: {to_email} | {url}", flush=True)
        return

    detected_at = datetime.now(IST).strftime("%d %b %Y, %I:%M:%S %p IST")
    subject = f"🚨 NovaSearch Shield Alert: High-Risk URL Detected ({risk_percent}%)"

    text_body = (
        f"NovaSearch Shield flagged a high-risk phishing URL.\n\n"
        f"Flagged URL: {url}\n"
        f"Search Query: {query}\n"
        f"Risk Score: {risk_percent}% (DANGER)\n"
        f"Detected At: {detected_at}\n"
    )

    html_body = f"""
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;max-width:560px;margin:0 auto;background:#0f172a;color:#f8fafc;border-radius:12px;overflow:hidden;border:1px solid #334155;">
      <div style="background:linear-gradient(135deg,#0ea5e9,#0284c7);padding:18px 24px;">
        <h2 style="margin:0;font-size:18px;color:#ffffff;">NovaSearch Shield — Security Alert</h2>
        <p style="margin:4px 0 0;font-size:12px;color:#e0f2fe;">Automated Threat Detection System</p>
      </div>
      <div style="padding:24px;">
        <p style="margin:0 0 16px;font-size:14px;color:#cbd5e1;line-height:1.5;">
          A high-risk URL was flagged by the real-time XGBoost threat classifier during your session.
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
      </div>
    </div>
    """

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

    print(f"[WORKER] Email sent successfully to {to_email} | {url} | {detected_at}", flush=True)


def process_job(job: dict):
    if job.get("type") == "phishing_alert":
        p = job.get("payload", {})
        send_alert_email(
            to_email=p.get("email", ""),
            query=p.get("query", ""),
            url=p.get("url", ""),
            risk_percent=p.get("risk_percent", 0),
        )
    else:
        print(f"[WORKER] Unknown job type: {job.get('type')}", flush=True)


class HealthHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"NovaSearch Worker OK")

    def log_message(self, format, *args):
        return  # logs clean rakhne ke liye


def start_health_server():
    port = int(os.getenv("PORT", "10000"))
    HTTPServer(("0.0.0.0", port), HealthHandler).serve_forever()


def main():
    threading.Thread(target=start_health_server, daemon=True).start()
    print(f"[WORKER] Started listening on queue '{QUEUE_NAME}'...", flush=True)
    while True:
        try:
            item = r.brpop(QUEUE_NAME, timeout=5)
            if item:
                _, raw_job = item
                process_job(json.loads(raw_job))
        except redis.TimeoutError:
            continue
        except Exception as e:
            print(f"[WORKER ERROR] {e}", flush=True)
            time.sleep(2)


if __name__ == "__main__":
    main()