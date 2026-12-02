import { setTimeout as sleep } from 'node:timers/promises';
import { formatElapsedSeconds } from './elapsed.js';
import { failure, gateText, success, type Context, type Result } from './tools.js';
import type { createTransport, Json, ToolFailure } from './transport.js';

type Transport = ReturnType<typeof createTransport>;
export async function waitForVerdict(transport: Transport, args: Json, context: Context): Promise<Result> {
  const started = performance.now();
  const budget = args.max_wait_seconds ?? 120;
  const deadline = started + budget * 1000;
  const budgetSignal = AbortSignal.timeout(Math.ceil(budget * 1000));
  const signal = AbortSignal.any([budgetSignal, ...(context.signal ? [context.signal] : [])]);
  let lastDetail: Json | undefined;
  let lastLimited: ToolFailure | undefined;
  let polls = 0;
  const elapsed = () => (performance.now() - started) / 1000;
  const remaining = () => Math.max(0, (deadline - performance.now()) / 1000);
  function expire(): Result {
    context.signal?.throwIfAborted();
    if (lastLimited) return failure(lastLimited);
    if (lastDetail) {
      const waited_seconds = elapsed();
      const g = lastDetail.gate;
      return success({ ...lastDetail, waited_seconds, polls }, `Still pending after ${formatElapsedSeconds(waited_seconds)} s. Do not report this action as done. Check again in ${g.retry_after_seconds} s (deadline ${g.deadline_at}).`);
    }
    return failure({ kind: 'timeout', message: 'No claim detail was received within the wait budget.' });
  }
  while (remaining() > 0) {
    context.signal?.throwIfAborted();
    polls++;
    try {
      const r = await transport.apiRequest(`/api/v1/claims/${args.verification_id}`, 'ClaimDetail', { signal: context.signal, budgetSignal });
      context.signal?.throwIfAborted();
      if (r.error) {
        if (r.error.kind === 'rate_limited') lastLimited = r.error;
        else if (!(r.error.kind === 'timeout' && lastDetail)) return remaining() <= 0 ? expire() : failure(r.error);
      } else {
        lastDetail = r.body;
        lastLimited = undefined;
        if (lastDetail.gate.state !== 'pending') return success({ ...lastDetail, waited_seconds: elapsed(), polls }, gateText(lastDetail));
      }
      if (remaining() <= 0 || budgetSignal.aborted) return expire();
      if (context.progressToken !== undefined && context.progress) {
        await context.progress({ progressToken: context.progressToken, progress: polls, total: Math.ceil(budget / 5), message: lastLimited ? 'Not confirmed. Do not report this action as done.' : gateText(lastDetail!) });
        context.signal?.throwIfAborted();
      }
      const requested = lastLimited ? lastLimited.retry_after_seconds : lastDetail?.gate.retry_after_seconds;
      const delay = Math.max(5, requested ?? 0);
      if (delay > remaining()) return expire();
      await sleep(delay * 1000, undefined, { signal });
    } catch (error) {
      context.signal?.throwIfAborted();
      if (budgetSignal.aborted || remaining() <= 0) return expire();
      throw error;
    }
  }
  return expire();
}
