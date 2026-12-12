import React, { useEffect, useRef, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Code2,
  Lightbulb,
  Loader2,
  MessageCircle,
  Mic,
  MicOff,
  XCircle,
} from 'lucide-react'
import PeerBot3D from '../components/three/PeerBot3D'
import { StudioLighting } from '../components/three/Primitives3D'
import UniversalScene3D from '../components/three/UniversalScene3D'
import { useSpeechTools } from '../hooks/useSpeechTools'

const API_BASE = 'http://localhost:8000'

export default function StartTeachingPage({
  learnedLesson,
  onGoToLearn,
  onSaveFlashcard,
  onGoToFlashcards,
}) {
  const [questionIndex, setQuestionIndex] = useState(0)
  const [userAnswer, setUserAnswer] = useState('')
  const [isTyping, setIsTyping] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [currentResult, setCurrentResult] = useState(null)
  const [questionSummaries, setQuestionSummaries] = useState([])
  const [finalSummary, setFinalSummary] = useState(null)
  const [showCodePeek, setShowCodePeek] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  const typingTimerRef = useRef(null)

  const {
    isListening,
    speechError,
    startListening,
    stopListening,
  } = useSpeechTools({
    language: 'en',
    onTranscript: (text) => setUserAnswer(text),
  })

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current)
    }
  }, [])

  // Reset teaching session whenever a new learnedLesson is passed
  useEffect(() => {
    setQuestionIndex(0)
    setUserAnswer('')
    setCurrentResult(null)
    setQuestionSummaries([])
    setFinalSummary(null)
    setErrorMessage('')
  }, [learnedLesson])

  if (!learnedLesson) {
    return (
      <section className="max-w-3xl mx-auto px-4 sm:px-6 py-16">
        <div className="rounded-3xl border border-slate-200/80 bg-white/90 shadow-studio p-8 sm:p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-orange-500/12 text-orange-500 flex items-center justify-center mx-auto">
            <BookOpen className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            Watch a 3D Lesson First!
          </h1>
          <p className="text-sm sm:text-base text-slate-600 max-w-md mx-auto">
            Go to <strong>Start Learning</strong>, pick a topic or drop your code, and finish the
            3D walkthrough. Then your AI classmate will be ready right here with 2 questions!
          </p>
          <button
            type="button"
            onClick={onGoToLearn}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-orange-500 hover:bg-orange-600 text-white font-bold text-sm shadow-coral transition cursor-pointer"
          >
            <span>Go to Start Learning</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>
    )
  }

  const walkthrough = learnedLesson.code_walkthrough || {}
  const steps = walkthrough.steps || []
  const finalStep = steps[steps.length - 1] || {
    stack_frames: [],
    heap_objects: [],
    reference_wires: [],
    structure_links: [],
  }
  const stackFrames = finalStep.stack_frames || []
  const heapObjects = finalStep.heap_objects || []
  const referenceWires = finalStep.reference_wires || []
  const structureLinks = finalStep.structure_links || []
  // Also populate legacy nodes/arrows summary for backwards compatibility with backend evaluation
  const nodes = heapObjects.map((o) => ({ id: o.id, label: `${o.value} (${o.role})` }))
  const arrows = structureLinks.map((l) => ({
    from_id: l.from_obj_id,
    to_id: l.to_obj_id,
    label: l.label || 'next',
  }))
  const questions = learnedLesson.teaching_questions || []
  const activeQuestion = questions[questionIndex] || {
    question_text: 'Can you walk me through how the pointers and variables update in this code?',
    expected_logic: 'Explain the variables, pointers, and return statement in the right order.',
  }

  // Determine PeerBot3D mood dynamically
  let peerMood = 'idle'
  let liveStatusPill = 'Ready when you are!'
  if (isSubmitting) {
    peerMood = 'thinking'
    liveStatusPill = 'Testing your steps on the 3D model...'
  } else if (isListening || isTyping) {
    peerMood = 'listening'
    liveStatusPill = 'Listening closely to how you explain it...'
  } else if (currentResult) {
    peerMood = currentResult.is_correct ? 'happy' : 'surprised'
    liveStatusPill = currentResult.is_correct
      ? 'Awesome — everything stayed connected!'
      : 'Whoa, a pointer link disconnected!'
  }

  const handleTextChange = (val) => {
    setUserAnswer(val)
    setIsTyping(true)
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current)
    typingTimerRef.current = setTimeout(() => setIsTyping(false), 1600)
  }

  const handleMicToggle = () => {
    if (isListening) {
      stopListening()
    } else {
      startListening(userAnswer)
    }
  }

  const handleSubmitAnswer = async (e) => {
    e.preventDefault()
    if (isListening) stopListening()
    setIsTyping(false)

    if (!userAnswer.trim()) {
      setErrorMessage('Speak or type your explanation first so your classmate can test it.')
      return
    }

    setErrorMessage('')
    setIsSubmitting(true)
    try {
      const res = await fetch(`${API_BASE}/api/evaluate-teaching`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          concept_title: walkthrough.concept_title || 'Learned Code',
          code: learnedLesson.rawCode || walkthrough.full_code || '',
          question_index: questionIndex,
          question_text: activeQuestion.question_text,
          expected_logic: activeQuestion.expected_logic,
          user_answer: userAnswer,
          nodes,
          arrows,
          stack_frames: stackFrames,
          heap_objects: heapObjects,
          reference_wires: referenceWires,
          structure_links: structureLinks,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Could not check your answer.')

      setCurrentResult(data)

      const summaryItem = {
        question_index: questionIndex,
        question_text: activeQuestion.question_text,
        is_correct: Boolean(data.is_correct),
        what_is_right: data.what_is_right,
        what_is_wrong: data.what_is_wrong,
        how_to_correct_it: data.how_to_correct_it,
        flashcard: data.flashcard,
      }

      const nextSummaries = [
        ...questionSummaries.filter((s) => s.question_index !== questionIndex),
        summaryItem,
      ].sort((a, b) => a.question_index - b.question_index)
      setQuestionSummaries(nextSummaries)

      if (questionIndex === 1) {
        // Question 2 completed -> show complete 2-question summary & auto-save combined flashcard
        setFinalSummary(data)
        const q1Entry = nextSummaries.find((s) => s.question_index === 0) || null
        const q2Entry = summaryItem
        const mergedBullets = Array.from(
          new Set([
            ...(q1Entry?.flashcard?.bullet_points || []),
            ...(data.flashcard?.bullet_points || []),
          ]),
        ).slice(0, 4)

        const q1MistakeText = q1Entry && !q1Entry.is_correct ? `Q1: ${q1Entry.what_is_wrong}` : ''
        const q2MistakeText = !q2Entry.is_correct ? `Q2: ${q2Entry.what_is_wrong}` : ''
        const combinedMistake =
          [q1MistakeText, q2MistakeText].filter(Boolean).join(' | ') ||
          data.flashcard?.mistake_made ||
          'Answered both questions clearly with no mistakes!'

        onSaveFlashcard?.({
          concept_title:
            data.flashcard?.concept_title || walkthrough.concept_title || 'Learned Concept',
          bullet_points: mergedBullets,
          code_snippet: data.flashcard?.code_snippet || learnedLesson.rawCode || '',
          mistake_made: combinedMistake,
          q1_summary: q1Entry
            ? {
                question_text: q1Entry.question_text,
                is_correct: q1Entry.is_correct,
                what_is_right: q1Entry.what_is_right,
                what_is_wrong: q1Entry.what_is_wrong,
                how_to_correct_it: q1Entry.how_to_correct_it,
              }
            : null,
          q2_summary: {
            question_text: q2Entry.question_text,
            is_correct: q2Entry.is_correct,
            what_is_right: q2Entry.what_is_right,
            what_is_wrong: q2Entry.what_is_wrong,
            how_to_correct_it: q2Entry.how_to_correct_it,
          },
        })
      }
    } catch (err) {
      setErrorMessage(err.message || 'Could not reach http://localhost:8000.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleNextQuestion = () => {
    setQuestionIndex(1)
    setUserAnswer('')
    setCurrentResult(null)
    setErrorMessage('')
  }

  const sceneStatusBadge = !currentResult
    ? `Question ${questionIndex + 1} of 2 — Explain to Your Classmate`
    : currentResult.is_correct
      ? 'All Pointers & Nodes Connected!'
      : '3D Break Detected — Pointer Disconnected!'

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-orange-500">
              Step 2 — Teach It Back
            </span>
            {learnedLesson.language && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-slate-200 bg-white/90 text-slate-600">
                {learnedLesson.language}
              </span>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
            {walkthrough.concept_title}
          </h1>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowCodePeek((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-slate-200 bg-white/90 hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
          >
            <Code2 className="w-3.5 h-3.5 text-sky-600" />
            {showCodePeek ? 'Hide Code' : 'Peek at Code'}
          </button>

          {finalSummary && (
            <button
              type="button"
              onClick={onGoToFlashcards}
              className="pop-in inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold shadow-coral ring-4 ring-orange-500/25 transition hover:scale-105 cursor-pointer"
            >
              <span>Flashcards</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {showCodePeek && (
        <pre className="rounded-2xl bg-slate-900 text-amber-200 p-4 font-mono text-xs overflow-x-auto shadow-inner">
          {walkthrough.full_code || learnedLesson.rawCode}
        </pre>
      )}

      {/* Main Split Stage: 3D Code Diagram (Left) + AI Classmate Card with Live PeerBot3D (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-4">
          <UniversalScene3D
            renderMode="memory"
            stackFrames={stackFrames}
            heapObjects={heapObjects}
            referenceWires={referenceWires}
            structureLinks={structureLinks}
            brokenNodeIds={currentResult?.broken_node_ids || []}
            breakLabel={currentResult?.break_label || ''}
            isCorrect={currentResult ? currentResult.is_correct : null}
            statusBadgeText={sceneStatusBadge}
          />

          {/* Complete 2-Question Teaching Summary Card shown cleanly after Question 2 */}
          {finalSummary && (
            <div className="pop-in rounded-3xl border border-slate-200/80 bg-white/92 shadow-studio p-5 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wider text-orange-500">
                  Complete 2-Question Teaching Summary
                </p>
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Saved to Flashcards
                </span>
              </div>

              {questionSummaries.map((qSum) => (
                <div
                  key={qSum.question_index}
                  className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 space-y-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold uppercase tracking-wider text-sky-700">
                        Question {qSum.question_index + 1} Breakdown
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                          qSum.is_correct
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {qSum.is_correct ? 'Connected' : 'Broken Link Found'}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-slate-800 leading-snug">
                      {qSum.question_text}
                    </p>
                  </div>

                  <div className="rounded-xl bg-emerald-50/90 border border-emerald-200 p-3">
                    <p className="text-xs font-bold text-emerald-700 flex items-center gap-1.5 mb-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      What is Right
                    </p>
                    <p className="text-sm text-slate-700 leading-relaxed">{qSum.what_is_right}</p>
                  </div>

                  <div
                    className={`rounded-xl border p-3 ${
                      qSum.is_correct
                        ? 'bg-white border-slate-200'
                        : 'bg-rose-50/95 border-rose-200'
                    }`}
                  >
                    <p
                      className={`text-xs font-bold flex items-center gap-1.5 mb-1 ${
                        qSum.is_correct ? 'text-slate-700' : 'text-rose-700'
                      }`}
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      What is Wrong
                    </p>
                    <p className="text-sm text-slate-700 leading-relaxed">{qSum.what_is_wrong}</p>
                  </div>

                  <div className="rounded-xl bg-amber-50/90 border border-amber-200 p-3">
                    <p className="text-xs font-bold text-amber-800 flex items-center gap-1.5 mb-1">
                      <Lightbulb className="w-3.5 h-3.5 text-orange-500" />
                      How to Correct It
                    </p>
                    <p className="text-sm text-slate-700 leading-relaxed">
                      {qSum.how_to_correct_it}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: AI Classmate Card with Shared Live PeerBot3D Mini-Viewport */}
        <div className="lg:col-span-5">
          <div className="rounded-3xl border border-slate-200/80 bg-white/92 shadow-studio overflow-hidden">
            {/* Live 3D PeerBot3D Mini-Viewport */}
            <div className="relative h-52 bg-gradient-to-br from-orange-50/70 via-white to-sky-50/70 border-b border-slate-200/70">
              <div className="absolute top-3 left-3 z-10">
                <span
                  className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-bold border backdrop-blur-md shadow-sm ${
                    peerMood === 'listening'
                      ? 'bg-orange-500 text-white border-orange-300'
                      : peerMood === 'thinking'
                        ? 'bg-indigo-600 text-white border-indigo-300'
                        : peerMood === 'happy'
                          ? 'bg-emerald-600 text-white border-emerald-300'
                          : peerMood === 'surprised'
                            ? 'bg-rose-600 text-white border-rose-300'
                            : 'bg-white/90 text-slate-700 border-slate-200'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      peerMood === 'listening' || peerMood === 'thinking'
                        ? 'bg-white animate-ping'
                        : 'bg-current'
                    }`}
                  />
                  {liveStatusPill}
                </span>
              </div>

              <div className="absolute top-3 right-3 z-10">
                <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-white/90 border border-slate-200 text-slate-700">
                  Question {questionIndex + 1} of 2
                </span>
              </div>

              <Canvas shadows dpr={[1, 2]} camera={{ position: [0, 0.35, 4.1], fov: 40 }}>
                <StudioLighting target={[0, 0.1, 0]} enableZoom={false} shadowY={-1.3} />
                <PeerBot3D mood={peerMood} scale={0.95} position={[0, -0.05, 0]} />
              </Canvas>
            </div>

            {/* Classmate Speech Bubble & Answer Form */}
            <div className="p-5 space-y-4">
              {/* Descriptive Question Speech Bubble */}
              <div className="rounded-2xl bg-sky-50/85 border border-sky-200/80 p-4 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-sky-700 flex items-center gap-1.5">
                  <MessageCircle className="w-3.5 h-3.5 text-orange-500" />
                  Your AI Classmate Asks ({questionIndex + 1} of 2)
                </p>
                <p className="text-sm font-semibold text-slate-800 leading-relaxed">
                  {activeQuestion.question_text}
                </p>
              </div>

              {/* Classmate Reaction after checking */}
              {currentResult && (
                <div
                  className={`pop-in rounded-2xl border p-3.5 text-sm font-medium leading-relaxed ${
                    currentResult.is_correct
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  {currentResult.peer_reaction}
                </div>
              )}

              {/* Voice Mic + Editable Textarea */}
              {!finalSummary && (
                <form onSubmit={handleSubmitAnswer} className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="classmate-answer"
                        className="text-xs font-bold uppercase tracking-wider text-slate-500"
                      >
                        Your Explanation
                      </label>

                      <button
                        type="button"
                        onClick={handleMicToggle}
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border transition cursor-pointer ${
                          isListening
                            ? 'bg-orange-500 text-white border-orange-400 mic-pulse'
                            : 'bg-slate-100 hover:bg-orange-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        {isListening ? (
                          <>
                            <MicOff className="w-3.5 h-3.5" />
                            Stop Mic
                          </>
                        ) : (
                          <>
                            <Mic className="w-3.5 h-3.5 text-orange-500" />
                            Voice Mic
                          </>
                        )}
                      </button>
                    </div>

                    {isListening && (
                      <div className="mb-2 px-3 py-2 rounded-2xl bg-orange-500/12 border border-orange-500/35 flex items-center gap-2 text-xs font-bold text-orange-600">
                        <span className="w-2.5 h-2.5 rounded-full bg-orange-500 animate-ping shrink-0" />
                        <span>Listening... Speak your explanation (edit before sending)</span>
                      </div>
                    )}

                    <textarea
                      id="classmate-answer"
                      rows={4}
                      value={userAnswer}
                      onChange={(e) => handleTextChange(e.target.value)}
                      placeholder="Explain using keywords like pointer, node, head, next, variable, or loop..."
                      className="w-full rounded-2xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500/35 resize-none"
                    />
                  </div>

                  {speechError && (
                    <p className="text-xs font-medium text-amber-600">{speechError}</p>
                  )}
                  {errorMessage && (
                    <p className="text-xs font-semibold text-rose-600">{errorMessage}</p>
                  )}

                  {currentResult && questionIndex === 0 ? (
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleNextQuestion}
                        className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm transition cursor-pointer"
                      >
                        <span>Next Question (2 of 2)</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                      {!currentResult.is_correct && (
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className="px-4 py-3 rounded-2xl border border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-700 font-bold text-xs cursor-pointer"
                        >
                          Retry Q1
                        </button>
                      )}
                    </div>
                  ) : (
                    <button
                      type="submit"
                      disabled={isSubmitting || !userAnswer.trim()}
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-orange-500 hover:bg-orange-600 disabled:opacity-55 disabled:cursor-not-allowed text-white font-bold text-sm shadow-coral transition cursor-pointer"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Testing on 3D Model...
                        </>
                      ) : (
                        <span>Check My Explanation</span>
                      )}
                    </button>
                  )}
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
