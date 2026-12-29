import type { DetectedHazard, LogicValue, SignalTransition } from './types';
import { roundNs } from './delays';

/**
 * Returns the piecewise-constant logic value of a signal at `timeNs`.
 */
export function getSignalValueAt(
  transitions: SignalTransition[],
  timeNs: number,
): LogicValue {
  if (transitions.length === 0) return 'Z';
  let val: LogicValue = transitions[0].value;
  for (let i = 0; i < transitions.length; i++) {
    if (transitions[i].timeNs <= timeNs + 1e-6) {
      val = transitions[i].value;
    } else {
      break;
    }
  }
  return val;
}

/**
 * Appends new transitions onto an existing signal trace, deduplicating redundant
 * same-value points and overwriting identical timestamps cleanly.
 */
export function appendTransitions(
  existing: SignalTransition[],
  incoming: SignalTransition[],
  maxTransitions = 600,
): SignalTransition[] {
  if (incoming.length === 0) return existing;
  const out = existing.slice();
  for (const tr of incoming) {
    const t = roundNs(tr.timeNs);
    const last = out[out.length - 1];
    if (last && Math.abs(last.timeNs - t) < 1e-6) {
      // Same timestamp: update in place, and collapse if it now matches the point before it
      last.value = tr.value;
      if (out.length >= 2 && out[out.length - 2].value === last.value) {
        out.pop();
      }
    } else if (!last || last.value !== tr.value) {
      out.push({ timeNs: t, value: tr.value });
    }
  }
  if (out.length > maxTransitions) {
    return out.slice(out.length - maxTransitions);
  }
  return out;
}

/**
 * Detects static-1, static-0, and dynamic hazards (glitches) occurring on a channel
 * during a single timing settle window.
 *
 * - Static-1 hazard: signal starts at 1, drops away from 1 for > 0 ns, and settles back to 1.
 * - Static-0 hazard: signal starts at 0, rises away from 0 for > 0 ns, and settles back to 0.
 * - Dynamic hazard: signal changes 0 -> 1 or 1 -> 0 with >= 3 transitions in the settle window.
 */
export function detectHazardsInWindow(
  channelId: string,
  prevValue: LogicValue,
  windowTransitions: SignalTransition[],
): DetectedHazard[] {
  if (windowTransitions.length < 2) return [];

  // Compress consecutive duplicate values within the window
  const clean: SignalTransition[] = [];
  for (const tr of windowTransitions) {
    const prev = clean[clean.length - 1];
    if (prev && Math.abs(prev.timeNs - tr.timeNs) < 1e-6) {
      prev.value = tr.value;
      if (clean.length >= 2 && clean[clean.length - 2].value === prev.value) {
        clean.pop();
      }
    } else if (!prev) {
      if (tr.value !== prevValue) {
        clean.push({ timeNs: roundNs(tr.timeNs), value: tr.value });
      }
    } else if (prev.value !== tr.value) {
      clean.push({ timeNs: roundNs(tr.timeNs), value: tr.value });
    }
  }

  if (clean.length < 2) return [];

  const vFinal = clean[clean.length - 1].value;
  const hazards: DetectedHazard[] = [];

  if (prevValue === 1 && vFinal === 1) {
    let pulseStart: number | null = null;
    for (const tr of clean) {
      if (tr.value !== 1 && pulseStart === null) {
        pulseStart = tr.timeNs;
      } else if (tr.value === 1 && pulseStart !== null) {
        const widthNs = roundNs(tr.timeNs - pulseStart);
        if (widthNs > 0) {
          hazards.push({
            id: `${channelId}:s1:${pulseStart}:${tr.timeNs}`,
            channelId,
            kind: 'static-1',
            startNs: pulseStart,
            endNs: tr.timeNs,
            widthNs,
          });
        }
        pulseStart = null;
      }
    }
    return hazards;
  }

  if (prevValue === 0 && vFinal === 0) {
    let pulseStart: number | null = null;
    for (const tr of clean) {
      if (tr.value !== 0 && pulseStart === null) {
        pulseStart = tr.timeNs;
      } else if (tr.value === 0 && pulseStart !== null) {
        const widthNs = roundNs(tr.timeNs - pulseStart);
        if (widthNs > 0) {
          hazards.push({
            id: `${channelId}:s0:${pulseStart}:${tr.timeNs}`,
            channelId,
            kind: 'static-0',
            startNs: pulseStart,
            endNs: tr.timeNs,
            widthNs,
          });
        }
        pulseStart = null;
      }
    }
    return hazards;
  }

  if (
    ((prevValue === 0 && vFinal === 1) || (prevValue === 1 && vFinal === 0)) &&
    clean.length >= 3
  ) {
    const startNs = clean[0].timeNs;
    const endNs = clean[clean.length - 1].timeNs;
    const widthNs = roundNs(endNs - startNs);
    if (widthNs > 0) {
      hazards.push({
        id: `${channelId}:dyn:${startNs}:${endNs}`,
        channelId,
        kind: 'dynamic',
        startNs,
        endNs,
        widthNs,
      });
    }
  }

  return hazards;
}
