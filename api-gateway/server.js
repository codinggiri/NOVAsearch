const express = require("express");
const cors = require("cors");
const { createClient } = require("redis");
const { createProxyMiddleware } = require("http-proxy-middleware");

const app = express();
const PORT = process.env.PORT || 3000;
const ML_SERVICE_URL = process.env.ML_SERVICE_URL || "http://ml-service:8000";
const REDIS_URL = process.env.REDIS_URL || "redis://redis:6379";

app.use(cors());

const redisClient = createClient({ url: REDIS_URL });
redisClient.on("error", (err) => console.error("[Gateway Redis Error]", err));
redisClient.connect().catch(() => {});

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "ok", service: "api-gateway" });
});

// Simple Redis Rate Limiter (60 req / min per IP)
app.use(async (req, res, next) => {
  try {
    if (!redisClient.isReady) return next();
    const key = `ratelimit:${req.ip}`;
    const count = await redisClient.incr(key);
    if (count === 1) await redisClient.expire(key, 60);
    if (count > 60) {
      return res.status(429).json({ error: "Too many requests. Please slow down." });
    }
  } catch (err) {
    // Fail open so search stays available if Redis hiccups
  }
  next();
});

// Async Webhook Enqueue -> sends job to Redis queue for `workers` service
app.post("/alert-webhook", express.json(), async (req, res) => {
  try {
    const job = JSON.stringify({
      type: "phishing_alert",
      payload: req.body,
      queued_at: new Date().toISOString(),
    });
    await redisClient.lPush("novasearch:jobs", job);
    return res.status(202).json({ queued: true, message: "Alert queued for worker" });
  } catch (err) {
    return res.status(500).json({ error: "Failed to queue alert job" });
  }
});

// Proxy all other API routes to ml-service
app.use(
  "/",
  createProxyMiddleware({
    target: ML_SERVICE_URL,
    changeOrigin: true,
  })
);

app.listen(PORT, () => {
  console.log(`NovaSearch API Gateway running on port ${PORT} -> ${ML_SERVICE_URL}`);
});