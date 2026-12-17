import { brotliCompress, constants, gzip } from "node:zlib";
import { promisify } from "node:util";
import type { FastifyInstance } from "fastify";

const brotli = promisify(brotliCompress);
const gz = promisify(gzip);

const COMPRESSIBLE = /^(?:text\/|application\/(?:json|javascript|xml|manifest\+json|dxf)|image\/svg\+xml)/;
const MIN_BYTES = 1024;

export type ContentEncoding = "br" | "gzip";

export function pickEncoding(acceptEncoding: string | undefined): ContentEncoding | null {
  const accepted = String(acceptEncoding ?? "")
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter((part) => !/;\s*q=0(?:\.0*)?$/.test(part))
    .map((part) => part.split(";")[0]);
  return accepted.includes("br") ? "br" : accepted.includes("gzip") ? "gzip" : null;
}

/** `quality` is a brotli level; static files use a high one because the result is kept. */
export function compressBytes(bytes: Buffer, encoding: ContentEncoding, quality = 4): Promise<Buffer> {
  return encoding === "br"
    ? brotli(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: quality, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } })
    : gz(bytes);
}

/** Compresses text answers on the way out. Answers carrying login secrets stay uncompressed (BREACH). */
export function registerCompression(app: FastifyInstance): void {
  app.addHook("onSend", async (req, reply, payload) => {
    const type = String(reply.getHeader("content-type") ?? "");
    if (!COMPRESSIBLE.test(type) || reply.hasHeader("content-encoding") || req.url.startsWith("/api/v1/auth/")) return payload;
    if (typeof payload !== "string" && !Buffer.isBuffer(payload)) return payload;
    const bytes = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
    if (bytes.length < MIN_BYTES) return payload;
    const vary = String(reply.getHeader("vary") ?? "");
    reply.header("Vary", vary ? `${vary}, Accept-Encoding` : "Accept-Encoding");
    const encoding = pickEncoding(req.headers["accept-encoding"]);
    if (!encoding) return payload;
    reply.header("Content-Encoding", encoding);
    reply.removeHeader("content-length");
    return compressBytes(bytes, encoding);
  });
}
