import type { AiEvaluationDTO } from '@codesync/shared';
import { useEffect, useRef } from 'react';
import { formatDateTime } from '../lib/format';

interface EvaluationReportModalProps {
  evaluation: AiEvaluationDTO;
  language: string;
  roomSlug: string;
  onClose: () => void;
}

function getScoreBadgeClasses(score: number): {
  ring: string;
  text: string;
  bar: string;
  label: string;
} {
  if (score >= 80) {
    return {
      ring: 'border-emerald-500/40 bg-emerald-500/10',
      text: 'text-emerald-300',
      bar: 'bg-emerald-500',
      label: 'Sólido',
    };
  }
  if (score >= 60) {
    return {
      ring: 'border-amber-500/40 bg-amber-500/10',
      text: 'text-amber-300',
      bar: 'bg-amber-500',
      label: 'Aceptable',
    };
  }
  return {
    ring: 'border-rose-500/40 bg-rose-500/10',
    text: 'text-rose-300',
    bar: 'bg-rose-500',
    label: 'Requiere mejoras',
  };
}

export function EvaluationReportModal({
  evaluation,
  language,
  roomSlug,
  onClose,
}: EvaluationReportModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [onClose]);

  const scoreStyle = getScoreBadgeClasses(evaluation.score);
  const clampedScore = Math.min(100, Math.max(0, evaluation.score));
  const { summary, strengths, bugs } = evaluation.feedbackJson;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="evaluation-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center overscroll-contain bg-slate-950/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 px-6 py-4">
          <div className="min-w-0">
            <span className="inline-flex items-center rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
              Evaluación Técnica con IA
            </span>
            <h2
              id="evaluation-modal-title"
              className="mt-2 text-lg font-bold text-white text-balance"
            >
              Reporte de Entrevista ·{' '}
              <span translate="no" className="font-mono">
                {roomSlug}
              </span>
            </h2>
            <p className="text-xs text-slate-400">
              Lenguaje:{' '}
              <span translate="no" className="font-mono text-slate-200">
                {language}
              </span>{' '}
              ·{' '}
              <time dateTime={evaluation.createdAt} className="tabular-nums">
                {formatDateTime(evaluation.createdAt)}
              </time>
            </p>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-700 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
          >
            Cerrar
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-6 py-5 space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className={`rounded-xl border p-4 ${scoreStyle.ring}`}>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-400">Puntaje</p>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className={`text-3xl font-extrabold tabular-nums ${scoreStyle.text}`}>
                  {evaluation.score}
                </span>
                <span className="text-xs tabular-nums text-slate-400">
                  / 100 · {scoreStyle.label}
                </span>
              </div>
              <div
                role="progressbar"
                aria-valuenow={clampedScore}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Puntaje de evaluación técnica"
                className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-800"
              >
                <div
                  className={`h-full rounded-full ${scoreStyle.bar}`}
                  style={{ width: `${clampedScore}%` }}
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
              <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Complejidad Temporal
              </p>
              <p
                translate="no"
                className="mt-2 inline-flex rounded-md border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 font-mono text-sm font-semibold text-sky-300"
              >
                {evaluation.timeComplexity}
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
              <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Complejidad Espacial
              </p>
              <p
                translate="no"
                className="mt-2 inline-flex rounded-md border border-violet-500/30 bg-violet-500/10 px-2.5 py-1 font-mono text-sm font-semibold text-violet-300"
              >
                {evaluation.spaceComplexity}
              </p>
            </div>
          </div>

          <section className="rounded-xl border border-slate-800 bg-slate-950/50 p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Resumen Ejecutivo
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-200">{summary}</p>
          </section>

          <div className="grid gap-4 md:grid-cols-2">
            <section className="rounded-xl border border-emerald-500/20 bg-emerald-950/20 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider tabular-nums text-emerald-300">
                Fortalezas ({strengths.length})
              </h3>
              {strengths.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">Sin fortalezas registradas.</p>
              ) : (
                <ul className="mt-2.5 space-y-2 text-xs text-slate-200">
                  {strengths.map((item, idx) => (
                    <li key={`strength-${idx}`} className="flex gap-2">
                      <span aria-hidden="true" className="shrink-0 text-emerald-400">
                        ✓
                      </span>
                      <span className="min-w-0 break-words">{item}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-xl border border-rose-500/20 bg-rose-950/20 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider tabular-nums text-rose-300">
                Bugs y Casos Borde ({bugs.length})
              </h3>
              {bugs.length === 0 ? (
                <p className="mt-2 text-xs text-emerald-300">
                  No se detectaron bugs ni casos borde críticos.
                </p>
              ) : (
                <ul className="mt-2.5 space-y-2 text-xs text-slate-200">
                  {bugs.map((item, idx) => (
                    <li key={`bug-${idx}`} className="flex gap-2">
                      <span aria-hidden="true" className="shrink-0 text-rose-400">
                        !
                      </span>
                      <span className="min-w-0 break-words">{item}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>

        <div className="flex justify-end border-t border-slate-800 bg-slate-900/90 px-6 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
}
