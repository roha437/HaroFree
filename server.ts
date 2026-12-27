import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AnalyzeReplyRequestSchema, AnalyzeRequestSchema, CompareScopeRequestSchema, type ValidatedCompareScopeResponse } from './src/lib/schema.ts';
import { analyseLocal } from './src/lib/analyzer.ts';
import {
  callGeminiAnalysis,
  callGeminiReplyAnalysis,
  callGeminiScopeComparison,
  GEMINI_MODEL,
  GeminiClientError,
  isGeminiConfigured,
} from './server/geminiClient.ts';
import { runHybridAnalysis, type HybridAnalysisResult } from './server/hybridAnalyzer.ts';
import { runHybridReplyAnalysis } from './server/hybridReplyAnalyzer.ts';
import { runHybridScopeComparison } from './server/hybridScopeAnalyzer.ts';
import type { AnalyzeReplyResponse } from './src/types/harofree.ts';
import { createRateLimiter, createResponseCache } from './server/rateLimiter.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const parsedPort = Number(process.env.PORT);
const PORT = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort < 65536 ? parsedPort : 3000;
const ANALYZE_TIMEOUT_MS = 35000;

const rateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
  maxKeys: 500,
});

const responseCache = createResponseCache<HybridAnalysisResult>({
  ttlMs: 120_000,
  maxEntries: 50,
});

const replyResponseCache = createResponseCache<AnalyzeReplyResponse>({
  ttlMs: 120_000,
  maxEntries: 50,
});

const scopeResponseCache = createResponseCache<ValidatedCompareScopeResponse>({
  ttlMs: 120_000,
  maxEntries: 50,
});

const inFlightRequests = new Map<string, Promise<HybridAnalysisResult>>();
const inFlightReplyRequests = new Map<string, Promise<AnalyzeReplyResponse>>();
const inFlightScopeRequests = new Map<string, Promise<ValidatedCompareScopeResponse>>();

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return (req.socket.remoteAddress ?? 'unknown').slice(0, 64);
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.use(express.json({ limit: '64kb' }));

  // Safe JSON parse error handler
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (
      err instanceof SyntaxError &&
      typeof err === 'object' &&
      err !== null &&
      'status' in err &&
      (err as { status?: number }).status === 400
    ) {
      res.status(400).json({
        error: 'invalid_json',
        message: 'Invalid JSON request body.',
        fallbackAvailable: true,
      });
      return;
    }
    next(err);
  });

  app.get('/api/v1/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      mode: 'hybrid',
      geminiConfigured: isGeminiConfigured(),
      model: GEMINI_MODEL,
    });
  });

  app.post('/api/v1/analyze', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const limit = rateLimiter.check(ip);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({
        error: 'quota_exhausted',
        message: `Rate limit reached. Please wait ${limit.retryAfterSeconds}s and retry, or continue with Local Analysis.`,
        fallbackAvailable: true,
      });
      return;
    }

    const parsed = AnalyzeRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'invalid_request',
        message: parsed.error.issues[0]?.message ?? 'Invalid analysis request.',
        fallbackAvailable: true,
      });
      return;
    }

    const { text } = parsed.data;
    const cacheKey = responseCache.hashKey(text);
    const cached = responseCache.get(cacheKey);
    if (cached) {
      res.setHeader('X-HaroFree-Cache', 'HIT');
      res.json(cached);
      return;
    }

    const existingFlight = inFlightRequests.get(cacheKey);
    if (existingFlight) {
      try {
        const result = await existingFlight;
        res.setHeader('X-HaroFree-Cache', 'DEDUP');
        res.json(result);
        return;
      } catch (err) {
        const gErr =
          err instanceof GeminiClientError
            ? err
            : new GeminiClientError(
                'upstream_error',
                'Gemini AI could not complete this request. You can continue with Local Analysis.'
              );
        res.status(gErr.httpStatus).json({
          error: gErr.code,
          message: gErr.message,
          fallbackAvailable: true,
        });
        return;
      }
    }

    if (!isGeminiConfigured()) {
      res.status(503).json({
        error: 'missing_key',
        message:
          'Gemini AI credentials are not configured on the server. You can continue with Local Analysis.',
        fallbackAvailable: true,
      });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ANALYZE_TIMEOUT_MS);

    const flightPromise = runHybridAnalysis(
      text,
      callGeminiAnalysis,
      analyseLocal,
      { signal: controller.signal, model: GEMINI_MODEL }
    );
    inFlightRequests.set(cacheKey, flightPromise);

    try {
      const result = await flightPromise;
      responseCache.set(cacheKey, result);
      res.setHeader('X-HaroFree-Cache', 'MISS');
      res.json(result);
    } catch (err) {
      const gErr =
        err instanceof GeminiClientError
          ? err
          : new GeminiClientError(
              'upstream_error',
              'Gemini AI could not complete this request. Your request is preserved—you can continue with Local Analysis.'
            );
      res.status(gErr.httpStatus).json({
        error: gErr.code,
        message: gErr.message,
        fallbackAvailable: true,
      });
    } finally {
      clearTimeout(timer);
      inFlightRequests.delete(cacheKey);
    }
  });

  app.post('/api/v1/analyze-reply', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const limit = rateLimiter.check(ip);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({
        error: 'quota_exhausted',
        message: `Rate limit reached. Please wait ${limit.retryAfterSeconds}s and retry, or continue with Local Reply Analysis.`,
        fallbackAvailable: true,
      });
      return;
    }

    const parsed = AnalyzeReplyRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'invalid_request',
        message: parsed.error.issues[0]?.message ?? 'Invalid reply analysis request.',
        fallbackAvailable: true,
      });
      return;
    }

    const payload = parsed.data;
    const cacheKey = replyResponseCache.hashKey(
      JSON.stringify({
        replyText: payload.replyText,
        domain: payload.domain,
        questions: payload.questions.map((q) => ({ id: q.id, text: q.text, included: q.included })),
        findings: payload.findings.map((f) => ({ id: f.id, value: f.value, status: f.status, scope: f.scope })),
      })
    );

    const cached = replyResponseCache.get(cacheKey);
    if (cached) {
      res.setHeader('X-HaroFree-Cache', 'HIT');
      res.json(cached);
      return;
    }

    const existingFlight = inFlightReplyRequests.get(cacheKey);
    if (existingFlight) {
      try {
        const result = await existingFlight;
        res.setHeader('X-HaroFree-Cache', 'DEDUP');
        res.json(result);
        return;
      } catch (err) {
        const gErr =
          err instanceof GeminiClientError
            ? err
            : new GeminiClientError(
                'upstream_error',
                'Gemini AI could not validate this reply. You can continue with Local Reply Analysis.'
              );
        res.status(gErr.httpStatus).json({
          error: gErr.code,
          message: gErr.message,
          fallbackAvailable: true,
        });
        return;
      }
    }

    if (!isGeminiConfigured()) {
      res.status(503).json({
        error: 'missing_key',
        message:
          'Gemini AI credentials are not configured on the server. You can continue with Local Reply Analysis.',
        fallbackAvailable: true,
      });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ANALYZE_TIMEOUT_MS);

    const flightPromise = runHybridReplyAnalysis(payload, callGeminiReplyAnalysis, {
      signal: controller.signal,
      model: GEMINI_MODEL,
    });
    inFlightReplyRequests.set(cacheKey, flightPromise);

    try {
      const result = await flightPromise;
      replyResponseCache.set(cacheKey, result);
      res.setHeader('X-HaroFree-Cache', 'MISS');
      res.json(result);
    } catch (err) {
      const gErr =
        err instanceof GeminiClientError
          ? err
          : new GeminiClientError(
              'upstream_error',
              'Gemini AI could not validate this reply. Your reply is preserved—you can continue with Local Reply Analysis.'
            );
      res.status(gErr.httpStatus).json({
        error: gErr.code,
        message: gErr.message,
        fallbackAvailable: true,
      });
    } finally {
      clearTimeout(timer);
      inFlightReplyRequests.delete(cacheKey);
    }
  });

  // Phase 3: Approved Scope Change Comparison (Hybrid Gemini + Local Verification)
  app.post('/api/v1/compare-scope', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const limit = rateLimiter.check(`scope:${ip}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({
        error: 'rate_limit',
        message: 'Too many scope comparison requests. Please wait briefly or continue with Local Scope Comparison.',
        fallbackAvailable: true,
      });
      return;
    }

    const parsed = CompareScopeRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'invalid_request',
        message: parsed.error.issues[0]?.message ?? 'Invalid scope comparison request.',
        fallbackAvailable: true,
      });
      return;
    }

    if (!isGeminiConfigured()) {
      res.status(503).json({
        error: 'missing_key',
        message: 'Gemini AI is not configured on this server. You can continue with Local Scope Comparison.',
        fallbackAvailable: true,
      });
      return;
    }

    const reqData = parsed.data;
    const cacheKey = scopeResponseCache.hashKey(
      `${reqData.domain}|v${reqData.baselineVersionNumber}|${JSON.stringify(reqData.baselineFindings)}|${reqData.changeRequestText}`
    );

    const cached = scopeResponseCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const existingPromise = inFlightScopeRequests.get(cacheKey);
    if (existingPromise) {
      try {
        const result = await existingPromise;
        res.json(result);
      } catch (err) {
        const gErr =
          err instanceof GeminiClientError
            ? err
            : new GeminiClientError(
                'upstream_error',
                'Gemini AI could not compare this scope request. Your message is preserved—you can continue with Local Scope Comparison.'
              );
        res.status(gErr.httpStatus).json({
          error: gErr.code,
          message: gErr.message,
          fallbackAvailable: true,
        });
      }
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ANALYZE_TIMEOUT_MS);

    const workPromise = (async (): Promise<ValidatedCompareScopeResponse> => {
      const geminiRaw = await callGeminiScopeComparison(
        {
          changeRequestText: reqData.changeRequestText,
          domain: reqData.domain,
          baselineVersionNumber: reqData.baselineVersionNumber,
          baselineFindings: reqData.baselineFindings,
        },
        controller.signal
      );
      const hybrid = runHybridScopeComparison(reqData, geminiRaw);
      scopeResponseCache.set(cacheKey, hybrid);
      return hybrid;
    })();

    inFlightScopeRequests.set(cacheKey, workPromise);

    try {
      const result = await workPromise;
      res.json(result);
    } catch (err) {
      const gErr =
        err instanceof GeminiClientError
          ? err
          : new GeminiClientError(
              'upstream_error',
              'Gemini AI could not compare this scope request. Your message is preserved—you can continue with Local Scope Comparison.'
            );
      res.status(gErr.httpStatus).json({
        error: gErr.code,
        message: gErr.message,
        fallbackAvailable: true,
      });
    } finally {
      clearTimeout(timer);
      inFlightScopeRequests.delete(cacheKey);
    }
  });

  // Return safe JSON 404 for unknown /api routes
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      error: 'not_found',
      message: 'API endpoint not found.',
    });
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const isProd = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        // Attach Vite's WebSocket/HMR server directly to Express's httpServer
        // so it shares PORT instead of leaving /@vite/client pointing at
        // unreachable side port 24678.
        hmr: { server: httpServer },
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    if (fs.existsSync(distDir) && fs.existsSync(indexHtmlPath)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(indexHtmlPath);
      });
    } else {
      console.error(
        `Production frontend build not found at ${indexHtmlPath}. Run "npm run build" before starting.`
      );
      app.get('*', (_req: Request, res: Response) => {
        res.status(503).json({
          error: 'build_missing',
          message: 'Production frontend build is missing. Run npm run build before starting.',
        });
      });
    }
  }

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    console.error(`Failed to bind server on 0.0.0.0:${PORT}:`, err.message);
    process.exit(1);
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `HaroFree server listening on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'})`
    );
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, closing HaroFree server...`);
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

const isDirectEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectEntry) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
