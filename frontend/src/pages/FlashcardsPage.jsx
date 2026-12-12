import React from 'react'
import { ArrowRight, BookOpen, CheckCircle2, Code2, Lightbulb, Trash2, XCircle } from 'lucide-react'

function QuestionSummaryBlock({ label, summary }) {
  if (!summary) return null
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-slate-50/85 p-3.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-extrabold uppercase tracking-wider text-sky-700">
          {label}
        </span>
        <span
          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
            summary.is_correct
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-rose-50 text-rose-700 border-rose-200'
          }`}
        >
          {summary.is_correct ? 'Right' : 'Needs Review'}
        </span>
      </div>

      {summary.question_text && (
        <p className="text-xs font-bold text-slate-800 leading-snug">{summary.question_text}</p>
      )}

      <div className="text-xs text-slate-700 space-y-1.5 leading-relaxed">
        <p className="flex items-start gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
          <span>
            <strong className="text-emerald-800">What is Right:</strong> {summary.what_is_right}
          </span>
        </p>
        <p className="flex items-start gap-1.5">
          <XCircle
            className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
              summary.is_correct ? 'text-slate-400' : 'text-rose-600'
            }`}
          />
          <span>
            <strong className={summary.is_correct ? 'text-slate-700' : 'text-rose-700'}>
              What is Wrong:
            </strong>{' '}
            {summary.what_is_wrong}
          </span>
        </p>
        <p className="flex items-start gap-1.5">
          <Lightbulb className="w-3.5 h-3.5 text-orange-500 mt-0.5 shrink-0" />
          <span>
            <strong className="text-amber-800">How to Correct It:</strong>{' '}
            {summary.how_to_correct_it}
          </span>
        </p>
      </div>
    </div>
  )
}

export default function FlashcardsPage({
  flashcards,
  onDeleteCard,
  onClearAll,
  onGoToLearn,
}) {
  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-orange-500">
            Long-Term Revision Deck
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 mt-1">
            My Saved Flashcards
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Simple takeaways, code snippets, and mistake reminders saved from every program you learned.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl border border-slate-200 bg-white/88 shadow-sm text-sm font-bold text-slate-800">
            <BookOpen className="w-4 h-4 text-orange-500" />
            {flashcards.length} {flashcards.length === 1 ? 'Card' : 'Cards'}
          </span>

          {flashcards.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="px-3.5 py-2 rounded-2xl border border-slate-200 bg-white/90 hover:bg-rose-50 hover:border-rose-200 text-xs font-bold text-slate-600 hover:text-rose-600 transition cursor-pointer"
            >
              Clear All
            </button>
          )}
        </div>
      </div>

      {/* Cards Grid or Friendly Empty State */}
      {flashcards.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/80 bg-white/88 shadow-studio p-10 text-center space-y-4">
          <p className="text-lg font-extrabold text-slate-900">
            No flashcards saved yet!
          </p>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Watch a 3D lesson in <strong>Start Learning</strong> and explain it back in{' '}
            <strong>Start Teaching</strong> to auto-save your first revision card here.
          </p>
          <button
            type="button"
            onClick={onGoToLearn}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-orange-500 hover:bg-orange-600 text-white font-bold text-sm shadow-coral transition cursor-pointer"
          >
            <span>Start Learning</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {flashcards.map((card) => (
            <article
              key={card.id}
              className="rounded-3xl border border-slate-200/80 bg-white/90 shadow-studio p-6 flex flex-col justify-between gap-4"
            >
              <div className="space-y-4">
                {/* Concept Title + Delete */}
                <div className="flex items-start justify-between gap-3">
                  <div>
                    {card.savedAt && (
                      <span className="text-[11px] font-semibold text-slate-400">
                        Saved {card.savedAt}
                      </span>
                    )}
                    <h2 className="text-lg font-extrabold text-slate-900">
                      {card.concept_title}
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => onDeleteCard(card.id)}
                    aria-label={`Delete ${card.concept_title}`}
                    className="p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-rose-50 hover:border-rose-200 text-slate-500 hover:text-rose-600 transition cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Simple Bullet Points */}
                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-sky-600">
                    Key Takeaways
                  </p>
                  <ul className="space-y-1.5">
                    {(card.bullet_points || []).map((bullet, bIdx) => (
                      <li
                        key={bIdx}
                        className="flex items-start gap-2 text-sm text-slate-700 leading-relaxed"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-orange-500 mt-2 shrink-0" />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Short Code Snippet */}
                {card.code_snippet && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <Code2 className="w-3.5 h-3.5 text-sky-600" />
                      Short Code Snippet
                    </p>
                    <pre className="rounded-2xl bg-slate-900 text-amber-200 px-4 py-3 font-mono text-xs overflow-x-auto leading-relaxed">
                      {card.code_snippet}
                    </pre>
                  </div>
                )}
              </div>

              {/* Question 1 & Question 2 Combined Feedback & Corrections */}
              {(card.q1_summary || card.q2_summary) ? (
                <div className="space-y-3">
                  <QuestionSummaryBlock label="Question 1 Feedback & Correction" summary={card.q1_summary} />
                  <QuestionSummaryBlock label="Question 2 Feedback & Correction" summary={card.q2_summary} />
                </div>
              ) : (
                <div className="rounded-2xl bg-amber-50/90 border border-amber-200 p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1.5 mb-1">
                    <Lightbulb className="w-3.5 h-3.5 text-orange-500" />
                    Mistake &amp; Fix Note
                  </p>
                  <p className="text-sm text-slate-700 leading-relaxed">{card.mistake_made}</p>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
