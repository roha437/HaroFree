import type { AnalysisResult, AnalyzeReplyRequest, AnalyzeReplyResponse, Finding } from '../types/harofree';
import {
  AnalyzeReplyRequestSchema,
  AnalyzeReplyResponseSchema,
  AnalyzeRequestSchema,
  AnalyzeResponseSchema,
  CompareScopeRequestSchema,
  CompareScopeResponseSchema,
  type ValidatedCompareScopeRequest,
  type ValidatedCompareScopeResponse,
  verifyEvidenceSpans,
} from './schema';

const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');

export function isRemoteApiConfigured(): boolean {
  // Same-origin Express backend (/api/v1/analyze) is available by default
  // without requiring VITE_API_BASE_URL.
  return true;
}

export function getRemoteApiBaseUrl(): string {
  return API_BASE_URL || 'same-origin (/api/v1/analyze)';
}

export function getRemoteAnalyzeEndpoint(): string {
  return `${API_BASE_URL}/api/v1/analyze`;
}

export function getRemoteAnalyzeReplyEndpoint(): string {
  return `${API_BASE_URL}/api/v1/analyze-reply`;
}

export function getRemoteCompareScopeEndpoint(): string {
  return `${API_BASE_URL}/api/v1/compare-scope`;
}

export interface BackendHealthStatus {
  checked: boolean;
  reachable: boolean;
  geminiConfigured: boolean;
  model: string | null;
}

export type RemoteErrorCode =
  | 'not_configured'
  | 'offline'
  | 'timeout'
  | 'aborted'
  | 'rate_limit'
  | 'missing_key'
  | 'server_error'
  | 'invalid_response';

export class RemoteAnalysisError extends Error {
  code: RemoteErrorCode;
  constructor(code: RemoteErrorCode, message: string) {
    super(message);
    this.name = 'RemoteAnalysisError';
    this.code = code;
  }
}

const ErrorPayloadSchema = {
  parse(raw: unknown): { error?: string; message?: string } | null {
    if (typeof raw !== 'object' || raw === null) return null;
    const obj = raw as Record<string, unknown>;
    return {
      error: typeof obj.error === 'string' ? obj.error : undefined,
      message: typeof obj.message === 'string' ? obj.message : undefined,
    };
  },
};

export async function fetchBackendHealth(signal?: AbortSignal): Promise<BackendHealthStatus> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/v1/health`, {
      method: 'GET',
      signal,
    });
    if (!res.ok) {
      return { checked: true, reachable: false, geminiConfigured: false, model: null };
    }
    const data = (await res.json()) as Record<string, unknown>;
    return {
      checked: true,
      reachable: true,
      geminiConfigured: Boolean(data.geminiConfigured),
      model: typeof data.model === 'string' ? data.model : null,
    };
  } catch {
    return { checked: true, reachable: false, geminiConfigured: false, model: null };
  }
}

const inflightClientRequests = new Map<string, Promise<AnalysisResult>>();

/**
 * Calls the same-origin Express backend (POST /api/v1/analyze) or optional
 * VITE_API_BASE_URL override.
 *
 * No request-body logging. Validates response with Zod and checks every
 * evidence span against submittedText; unverified confirmed claims are downgraded.
 */
export async function analyzeRemote(
  submittedText: string,
  signal?: AbortSignal,
  timeoutMs = 40000
): Promise<AnalysisResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new RemoteAnalysisError(
      'offline',
      'You appear to be offline. Your request is preserved—you can continue with Local Analysis.'
    );
  }

  const parsedReq = AnalyzeRequestSchema.safeParse({ text: submittedText, language: 'en' });
  if (!parsedReq.success) {
    throw new RemoteAnalysisError(
      'invalid_response',
      parsedReq.error.issues[0]?.message ?? 'Invalid request input.'
    );
  }

  const dedupKey = parsedReq.data.text;
  const existing = inflightClientRequests.get(dedupKey);
  if (existing && !signal) {
    return existing;
  }

  const execute = async (): Promise<AnalysisResult> => {
    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) {
        throw new RemoteAnalysisError('aborted', 'Analysis request cancelled.');
      }
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const timer = globalThis.setTimeout(() => controller.abort('timeout'), timeoutMs);

    try {
      const res = await fetch(getRemoteAnalyzeEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsedReq.data),
        signal: controller.signal,
      });

      if (!res.ok) {
        let parsedErr: { error?: string; message?: string } | null = null;
        try {
          parsedErr = ErrorPayloadSchema.parse(await res.json());
        } catch {
          parsedErr = null;
        }
        const safeMsg = parsedErr?.message;

        if (res.status === 429) {
          throw new RemoteAnalysisError(
            'rate_limit',
            safeMsg ?? 'Gemini AI quota or rate limit reached. Your request is preserved—please retry or use Local Analysis.'
          );
        }
        if (res.status === 503 || parsedErr?.error === 'missing_key') {
          throw new RemoteAnalysisError(
            'missing_key',
            safeMsg ?? 'Gemini AI credentials are not configured on the server. You can continue with Local Analysis.'
          );
        }
        if (res.status === 504) {
          throw new RemoteAnalysisError(
            'timeout',
            safeMsg ?? 'Gemini AI took too long to respond. Your request is preserved—please retry or use Local Analysis.'
          );
        }
        if (parsedErr?.error === 'invalid_response') {
          throw new RemoteAnalysisError(
            'invalid_response',
            safeMsg ?? 'Gemini AI returned an unexpected response format. You can continue with Local Analysis.'
          );
        }
        throw new RemoteAnalysisError(
          'server_error',
          safeMsg ?? `The analysis service responded with status ${res.status}. You can continue with Local Analysis.`
        );
      }

      const json: unknown = await res.json();
      const parsedRes = AnalyzeResponseSchema.safeParse(json);
      if (!parsedRes.success) {
        throw new RemoteAnalysisError(
          'invalid_response',
          'The analysis service returned an unexpected schema. Your request is preserved—you can continue with Local Analysis.'
        );
      }

      const verifiedFindings: Finding[] = parsedRes.data.findings.map((rf) => {
        const validEvidence = verifyEvidenceSpans(submittedText, rf.evidence);
        const downgraded =
          rf.status === 'confirmed' && rf.scope === 'included' && validEvidence.length === 0;
        return {
          id: rf.id,
          category: rf.category,
          title: rf.title ?? rf.category,
          value: rf.value,
          status: downgraded ? 'unclear' : rf.status,
          scope: rf.scope,
          evidence: validEvidence,
          explanation: downgraded
            ? `${rf.explanation} Returned evidence did not match the submitted text; confirmation withheld.`
            : rf.explanation,
          conflictGroup: rf.conflictGroup,
          owner: rf.owner,
          ownerSource: rf.ownerSource,
          kind: rf.kind ?? 'feature',
        };
      });

      return {
        mode: 'ai',
        domain: parsedRes.data.domain ?? 'general',
        suggestedTitle: parsedRes.data.suggestedTitle ?? 'Project Analysis',
        findings: verifiedFindings,
        model: parsedRes.data.model,
        verificationSummary: parsedRes.data.verificationSummary,
      };
    } catch (err) {
      if (err instanceof RemoteAnalysisError) throw err;
      if (controller.signal.aborted) {
        if (signal?.aborted) {
          throw new RemoteAnalysisError('aborted', 'Analysis request cancelled.');
        }
        throw new RemoteAnalysisError(
          'timeout',
          'The analysis request timed out. Your request is preserved—please retry or switch to Local Analysis.'
        );
      }
      throw new RemoteAnalysisError(
        'server_error',
        'Unable to reach the analysis service. Your request is preserved—you can continue with Local Analysis.'
      );
    } finally {
      globalThis.clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onExternalAbort);
    }
  };

  if (signal) {
    return execute();
  }

  const promise = execute().finally(() => {
    inflightClientRequests.delete(dedupKey);
  });
  inflightClientRequests.set(dedupKey, promise);
  return promise;
}

const inflightReplyClientRequests = new Map<string, Promise<AnalyzeReplyResponse>>();

/**
 * Calls the same-origin Express backend (POST /api/v1/analyze-reply) for
 * hybrid Gemini + local client reply validation.
 * Validates response with Zod and strictly verifies every quote against
 * `payload.replyText` (never against originalMessage).
 */
export async function analyzeReplyRemote(
  payload: AnalyzeReplyRequest,
  signal?: AbortSignal,
  timeoutMs = 40000
): Promise<AnalyzeReplyResponse> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new RemoteAnalysisError(
      'offline',
      'You appear to be offline. Your reply is preserved—you can continue with Local Reply Analysis.'
    );
  }

  const parsedReq = AnalyzeReplyRequestSchema.safeParse(payload);
  if (!parsedReq.success) {
    throw new RemoteAnalysisError(
      'invalid_response',
      parsedReq.error.issues[0]?.message ?? 'Invalid reply input.'
    );
  }

  const dedupKey = `${parsedReq.data.replyText.length}:${parsedReq.data.domain}:${parsedReq.data.replyText}`;
  const existing = inflightReplyClientRequests.get(dedupKey);
  if (existing && !signal) {
    return existing;
  }

  const execute = async (): Promise<AnalyzeReplyResponse> => {
    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) {
        throw new RemoteAnalysisError('aborted', 'Reply validation cancelled.');
      }
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const timer = globalThis.setTimeout(() => controller.abort('timeout'), timeoutMs);

    try {
      const res = await fetch(getRemoteAnalyzeReplyEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsedReq.data),
        signal: controller.signal,
      });

      if (!res.ok) {
        let parsedErr: { error?: string; message?: string } | null = null;
        try {
          parsedErr = ErrorPayloadSchema.parse(await res.json());
        } catch {
          parsedErr = null;
        }
        const safeMsg = parsedErr?.message;

        if (res.status === 429) {
          throw new RemoteAnalysisError(
            'rate_limit',
            safeMsg ?? 'Gemini AI quota or rate limit reached. Your reply is preserved—please retry or use Local Reply Analysis.'
          );
        }
        if (res.status === 503 || parsedErr?.error === 'missing_key') {
          throw new RemoteAnalysisError(
            'missing_key',
            safeMsg ?? 'Gemini AI credentials are not configured on the server. You can continue with Local Reply Analysis.'
          );
        }
        if (res.status === 504) {
          throw new RemoteAnalysisError(
            'timeout',
            safeMsg ?? 'Gemini AI took too long to respond. Your reply is preserved—please retry or use Local Reply Analysis.'
          );
        }
        if (parsedErr?.error === 'invalid_response') {
          throw new RemoteAnalysisError(
            'invalid_response',
            safeMsg ?? 'Gemini AI returned an unexpected reply schema. You can continue with Local Reply Analysis.'
          );
        }
        throw new RemoteAnalysisError(
          'server_error',
          safeMsg ?? `The reply validation service responded with status ${res.status}. You can continue with Local Reply Analysis.`
        );
      }

      const json: unknown = await res.json();
      const parsedRes = AnalyzeReplyResponseSchema.safeParse(json);
      if (!parsedRes.success) {
        throw new RemoteAnalysisError(
          'invalid_response',
          'The reply validation service returned an unexpected schema. Your reply is preserved—you can continue with Local Reply Analysis.'
        );
      }

      // Strictly verify every returned span against THIS reply's exact text
      const verifiedProposals = parsedRes.data.proposals
        .map((p) => {
          const validSpans = verifyEvidenceSpans(parsedReq.data.replyText, p.replyEvidence);
          return {
            ...p,
            replyEvidence: validSpans,
          };
        })
        .filter((p) => p.replyEvidence.length > 0);

      return {
        ...parsedRes.data,
        proposals: verifiedProposals,
      };
    } catch (err) {
      if (err instanceof RemoteAnalysisError) throw err;
      if (controller.signal.aborted) {
        if (signal?.aborted) {
          throw new RemoteAnalysisError('aborted', 'Reply validation cancelled.');
        }
        throw new RemoteAnalysisError(
          'timeout',
          'Reply validation timed out. Your reply is preserved—please retry or switch to Local Reply Analysis.'
        );
      }
      throw new RemoteAnalysisError(
        'server_error',
        'Unable to reach the reply validation service. Your reply is preserved—you can continue with Local Reply Analysis.'
      );
    } finally {
      globalThis.clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onExternalAbort);
    }
  };

  if (signal) {
    return execute();
  }

  const promise = execute().finally(() => {
    inflightReplyClientRequests.delete(dedupKey);
  });
  inflightReplyClientRequests.set(dedupKey, promise);
  return promise;
}

const inflightScopeClientRequests = new Map<string, Promise<ValidatedCompareScopeResponse>>();

export async function compareScopeRemote(
  payload: ValidatedCompareScopeRequest,
  signal?: AbortSignal,
  timeoutMs = 38000
): Promise<ValidatedCompareScopeResponse> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new RemoteAnalysisError(
      'offline',
      'You appear to be offline. Your change request is preserved—switch to Local Scope Comparison to continue.'
    );
  }

  const parsedReq = CompareScopeRequestSchema.safeParse(payload);
  if (!parsedReq.success) {
    throw new RemoteAnalysisError(
      'invalid_response',
      parsedReq.error.issues[0]?.message ?? 'Invalid scope comparison input.'
    );
  }

  const dedupKey = `${parsedReq.data.domain}|v${parsedReq.data.baselineVersionNumber}|${parsedReq.data.baselineFindings.length}|${parsedReq.data.changeRequestText}`;
  if (!signal) {
    const existing = inflightScopeClientRequests.get(dedupKey);
    if (existing) return existing;
  }

  const execute = async (): Promise<ValidatedCompareScopeResponse> => {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) {
        globalThis.clearTimeout(timer);
        throw new RemoteAnalysisError('aborted', 'Scope comparison cancelled.');
      }
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
      const res = await fetch(getRemoteCompareScopeEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsedReq.data),
        signal: controller.signal,
      });

      if (!res.ok) {
        let parsedErr: { error?: string; message?: string } | null = null;
        try {
          parsedErr = (await res.json()) as { error?: string; message?: string };
        } catch {
          parsedErr = null;
        }
        const safeMsg = typeof parsedErr?.message === 'string' && parsedErr.message.trim() ? parsedErr.message : null;
        if (res.status === 429) {
          throw new RemoteAnalysisError(
            'rate_limit',
            safeMsg ?? 'Too many scope comparison requests. Please wait briefly or use Local Scope Comparison.'
          );
        }
        if (res.status === 503 || parsedErr?.error === 'missing_key') {
          throw new RemoteAnalysisError(
            'missing_key',
            safeMsg ?? 'Gemini AI is not configured on this server. You can continue with Local Scope Comparison.'
          );
        }
        if (res.status === 504 || parsedErr?.error === 'timeout') {
          throw new RemoteAnalysisError(
            'timeout',
            safeMsg ?? 'Gemini AI took too long to compare scope. Your message is preserved—please retry or use Local Scope Comparison.'
          );
        }
        if (parsedErr?.error === 'invalid_response') {
          throw new RemoteAnalysisError(
            'invalid_response',
            safeMsg ?? 'Gemini AI returned an unexpected scope comparison schema. You can continue with Local Scope Comparison.'
          );
        }
        throw new RemoteAnalysisError(
          'server_error',
          safeMsg ?? `The scope comparison service responded with status ${res.status}. You can continue with Local Scope Comparison.`
        );
      }

      const json: unknown = await res.json();
      const parsedRes = CompareScopeResponseSchema.safeParse(json);
      if (!parsedRes.success) {
        throw new RemoteAnalysisError(
          'invalid_response',
          'The scope comparison service returned an unexpected schema. Your message is preserved—you can continue with Local Scope Comparison.'
        );
      }

      // Strictly verify every returned evidence span against THIS exact change request text
      const verifiedChanges = parsedRes.data.changes
        .map((c) => {
          const validSpans = verifyEvidenceSpans(parsedReq.data.changeRequestText, c.evidence);
          return { ...c, evidence: validSpans };
        })
        .filter((c) => c.evidence.length > 0);

      return { ...parsedRes.data, changes: verifiedChanges };
    } catch (err) {
      if (err instanceof RemoteAnalysisError) throw err;
      if (controller.signal.aborted) {
        if (signal?.aborted) {
          throw new RemoteAnalysisError('aborted', 'Scope comparison cancelled.');
        }
        throw new RemoteAnalysisError(
          'timeout',
          'Scope comparison timed out. Your message is preserved—please retry or use Local Scope Comparison.'
        );
      }
      throw new RemoteAnalysisError(
        'server_error',
        'Unable to reach the scope comparison service. Your message is preserved—you can continue with Local Scope Comparison.'
      );
    } finally {
      globalThis.clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onExternalAbort);
    }
  };

  if (signal) return execute();

  const promise = execute().finally(() => {
    inflightScopeClientRequests.delete(dedupKey);
  });
  inflightScopeClientRequests.set(dedupKey, promise);
  return promise;
}

