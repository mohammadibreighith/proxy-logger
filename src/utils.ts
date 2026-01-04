import crypto from "crypto";

export function safeHeadersForForward(original: Record<string, any>) {
  const headers = { ...original };

  delete headers["host"];
  delete headers["content-length"];
  delete headers["accept-encoding"];
  delete headers["connection"];
  delete headers["keep-alive"];
  delete headers["proxy-authenticate"];
  delete headers["proxy-authorization"];
  delete headers["te"];
  delete headers["trailers"];
  delete headers["transfer-encoding"];
  delete headers["upgrade"];

  return headers;
}

export function signatureHash(url: string, method: string, _body: any) {
  let cleanPath = url;

  try {
    // ✅ Always force relative parsing
    const parsed = url.startsWith("/")
      ? new URL(`http://dummy-base${url}`)
      : new URL(url, "http://dummy-base");

    cleanPath = parsed.pathname;

    const keepQueryFor = [
      "/transactions",
      "/bills",
      "/accounts",
      "/invoices",
      "/statements",
      "/customers",
      "/cards",
      "/lending",
      "/certifications",
      "/transfers",
      "/bpm-management",
      "/payroll",
    ];

    const shouldKeepQuery = keepQueryFor.some((prefix) =>
      cleanPath.startsWith(prefix)
    );

    if (shouldKeepQuery && parsed.search) {
      cleanPath += parsed.search;
    }
  } catch (err) {
    cleanPath = url.split("?")[0];
  }

  const hash = crypto.createHash("sha256");
  hash.update(JSON.stringify({ url: cleanPath, method }));
  return hash.digest("hex");
}
