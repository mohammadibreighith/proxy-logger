import "dotenv/config";
import express from "express";
import cors from "cors";
import axios from "axios";
import { prisma } from "./prisma";
import { log } from "./logger";
import { safeHeadersForForward, signatureHash } from "./utils";
import https from "https";

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
axios.defaults.httpsAgent = new https.Agent({ rejectUnauthorized: false });
const MOCK_MODE = (process.env.MOCK_MODE || "false") === "true";

const app = express();
const removeContext = (path: string): string => {
  return path.replace(/^\/[a-zA-Z]+-\d+/, "");
};

const PORT = Number(process.env.PORT || 3000);
const TARGET_BASE = process.env.TARGET_BASE!;
const LOG_SUCCESS_ONLY = process.env.LOG_SUCCESS_ONLY || false;
const BODY_LIMIT_MB = Number(process.env.BODY_LIMIT_MB || 5);
const REWRITE_EXISTING = (process.env.REWRITE_EXISTING || "true") === "true";

app.use(express.json({ limit: `${BODY_LIMIT_MB}mb` }));
app.use(express.urlencoded({ extended: true, limit: `${BODY_LIMIT_MB}mb` }));

app.use(cors({ origin: true }));

app.use(async (req, res) => {
  const start = Date.now();
  const urlWithoutContext = removeContext(req.originalUrl);
  const targetUrl = `${TARGET_BASE}${req.originalUrl}`;
  const method = req.method.toUpperCase();
  const requestBody = req.body ?? undefined;
  const headers = safeHeadersForForward(req.headers as any);

  if (MOCK_MODE) {
    const hash = signatureHash(urlWithoutContext, method, null);
    console.log(hash);
    const existing = await prisma.requestLog.findFirst({
      where: { hash },
    });

    if (existing) {
      log.info(`💾 Mock response served for ${req.originalUrl}`);
      return res.status(existing.status).json(existing.responseBody);
    } else {
      log.warn(`⚠️ No mock found for ${req.originalUrl}`);
      return res.status(404).json({ error: "Mock not found" });
    }
  }
  try {
    const response = await axios.request({
      method,
      url: targetUrl,
      data: requestBody,
      headers,
      validateStatus: () => true,
      timeout: 300000,
    });

    const durationMs = Date.now() - start;
    const isSuccess =
      response.status >= 200 &&
      response.status < 300 &&
      response.status !== 202;

    if (!LOG_SUCCESS_ONLY || isSuccess) {
      const hash = signatureHash(urlWithoutContext, method, null);

      const data = {
        url: urlWithoutContext,
        method,
        requestBody,
        responseBody: response.data,
        status: response.status,
        durationMs,
        hash,
      } as const;

      const existing = await prisma.requestLog.findUnique({
        where: { hash },
      });

      if (existing) {
        if (REWRITE_EXISTING) {
          await prisma.requestLog.update({
            where: { hash },
            data,
          });
        }
      } else {
        await prisma.requestLog.create({ data });
      }
    }

    res.status(response.status);

    const contentType = String(response.headers["content-type"] || "");
    if (contentType.includes("application/json")) {
      return res.json(response.data);
    }
    return res.send(response.data);
  } catch (err: any) {
    const durationMs = Date.now() - start;
    log.error(
      { err: err?.message, url: req.originalUrl, durationMs },
      "Proxy error",
    );

    return res.status(502).json({
      error: "Bad Gateway: upstream call failed",
      details: err?.message ?? "unknown",
    });
  }
});

app.listen(PORT, () => {
  log.info(`🚀 Proxy logger running on http://localhost:${PORT}`);
  log.info(`→ Forwarding requests to ${TARGET_BASE}`);
});
