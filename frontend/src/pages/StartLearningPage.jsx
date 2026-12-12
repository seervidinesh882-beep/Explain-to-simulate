import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  FastForward,
  FileCode2,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  UploadCloud,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react'
import UniversalScene3D from '../components/three/UniversalScene3D'
import { speakWithFemaleVoice, stopSpeech } from '../utils/speech'

const API_BASE = 'http://localhost:8000'
const ACCEPTED_EXTENSIONS = ['.pdf', '.docx', '.txt', '.c', '.cpp', '.java', '.py']
const PROGRAMMING_LANGUAGES = [
  'Auto-Detect',
  'C',
  'C++',
  'Java',
  'Python',
  'JavaScript',
]

const SAMPLE_CODE = `void insertAtHead(struct Node** head, int value) {
    struct Node* newNode = createNode(value);
    newNode->next = *head;
    *head = newNode;
    return;
}`

export default function StartLearningPage({ onLessonReady, onGoToTeach }) {
  const [programmingLanguage, setProgrammingLanguage] = useState('Auto-Detect')
  const [inputMode, setInputMode] = useState('code') // 'topic' | 'code'
  const [topicName, setTopicName] = useState('')
  const [code, setCode] = useState('')
  const [uploadedFilename, setUploadedFilename] = useState('')
  const [isDragging, setIsDragging] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [isDebugging, setIsDebugging] = useState(false)
  const [debugResult, setDebugResult] = useState(null)
  const [copiedCorrected, setCopiedCorrected] = useState(false)
  const [isLoadingLesson, setIsLoadingLesson] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  // Lesson & Sequential 2-Part Video Player State
  const [lesson, setLesson] = useState(null)
  const [stage, setStage] = useState('analogy') // 'analogy' (Part 1) -> 'walkthrough' (Part 2)
  const [analogyIdx, setAnalogyIdx] = useState(0)
  const [walkIdx, setWalkIdx] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isMuted, setIsMuted] = useState(false)
  const [videoCompleted, setVideoCompleted] = useState(false)

  const fileInputRef = useRef(null)
  const playbackSessionRef = useRef(0)
  const debugReqSeqRef = useRef(0)
  const debugSkipDebounceRef = useRef(false)

  const analogySteps = lesson?.daily_life_analogy?.steps || []
  const walkSteps = lesson?.code_walkthrough?.steps || []
  const activeAnalogyStep = analogySteps[analogyIdx] || null
  const activeWalkStep = walkSteps[walkIdx] || null

  const stopPlayback = useCallback(() => {
    playbackSessionRef.current += 1
    stopSpeech()
    setIsPlaying(false)
  }, [])

  useEffect(() => {
    return () => {
      stopSpeech()
    }
  }, [])

  // Sequential AI narration & automatic advancement across Part 1 (Analogy) -> Part 2 (Line 1..N)
  useEffect(() => {
    if (!lesson || !isPlaying) return undefined

    const currentCaption =
      stage === 'analogy'
        ? activeAnalogyStep?.caption || ''
        : activeWalkStep?.plain_explanation || ''

    if (!currentCaption) return undefined

    const sessionId = ++playbackSessionRef.current
    let fallbackTimer = null
    let safetyCheckTimer = null
    let finished = false

    const advance = () => {
      if (finished || playbackSessionRef.current !== sessionId) return
      finished = true
      if (fallbackTimer) clearTimeout(fallbackTimer)
      if (safetyCheckTimer) clearTimeout(safetyCheckTimer)

      if (stage === 'analogy') {
        if (analogyIdx < analogySteps.length - 1) {
          setAnalogyIdx((i) => i + 1)
        } else {
          // Stage 1 finished -> automatically transition to Stage 2 Line 1
          setStage('walkthrough')
          setWalkIdx(0)
        }
      } else if (walkIdx < walkSteps.length - 1) {
        setWalkIdx((i) => i + 1)
      } else {
        setIsPlaying(false)
        setVideoCompleted(true)
      }
    }

    const readingDurationMs = Math.max(3200, Math.min(8500, currentCaption.length * 58))
    let stepAdvanceDelayTimer = null

    if (isMuted || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      fallbackTimer = setTimeout(advance, readingDurationMs)
    } else {
      let startedSpeaking = false
      let endedSpeaking = false
      speakWithFemaleVoice({
        text: currentCaption,
        language: 'en',
        isMuted: false,
        onStart: () => {
          startedSpeaking = true
        },
        onEnd: () => {
          endedSpeaking = true
          // Wait a crisp 1.2s pause after utterance completes so narration never cuts off mid-sentence
          stepAdvanceDelayTimer = setTimeout(advance, 1200)
        },
      })

      safetyCheckTimer = setTimeout(() => {
        if (!endedSpeaking && !startedSpeaking && !window.speechSynthesis.speaking) {
          fallbackTimer = setTimeout(advance, readingDurationMs)
        }
      }, 1100)
    }

    return () => {
      finished = true
      if (fallbackTimer) clearTimeout(fallbackTimer)
      if (safetyCheckTimer) clearTimeout(safetyCheckTimer)
      if (stepAdvanceDelayTimer) clearTimeout(stepAdvanceDelayTimer)
      stopSpeech()
    }
  }, [
    activeAnalogyStep,
    activeWalkStep,
    analogyIdx,
    analogySteps.length,
    isMuted,
    isPlaying,
    lesson,
    stage,
    walkIdx,
    walkSteps.length,
  ])

  const runDebugCheck = useCallback(async (targetCode, lang) => {
    const trimmed = String(targetCode || '').trim()
    if (!trimmed) {
      setDebugResult(null)
      return null
    }
    const seq = ++debugReqSeqRef.current
    setIsDebugging(true)
    try {
      const res = await fetch(`${API_BASE}/api/debug-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: targetCode, language: lang }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Could not debug code.')
      const enriched = {
        ...data,
        sourceCode: targetCode,
        language: lang,
      }
      if (seq === debugReqSeqRef.current) {
        setDebugResult(enriched)
      }
      return enriched
    } catch {
      if (seq === debugReqSeqRef.current) {
        setDebugResult(null)
      }
      return null
    } finally {
      if (seq === debugReqSeqRef.current) {
        setIsDebugging(false)
      }
    }
  }, [])

  // Debounced auto-debugger (1.5s after user pauses typing/pasting in the code box)
  useEffect(() => {
    if (lesson || inputMode !== 'code') return undefined
    if (!code.trim()) {
      setDebugResult(null)
      setIsDebugging(false)
      return undefined
    }
    if (
      debugResult &&
      debugResult.sourceCode === code &&
      debugResult.language === programmingLanguage
    ) {
      return undefined
    }
    if (debugSkipDebounceRef.current) {
      debugSkipDebounceRef.current = false
      return undefined
    }

    setDebugResult(null)
    const timer = setTimeout(() => {
      runDebugCheck(code, programmingLanguage)
    }, 1500)

    return () => clearTimeout(timer)
  }, [code, programmingLanguage, inputMode, lesson, debugResult, runDebugCheck])

  const handleFileUpload = async (file) => {
    if (!file) return
    const dotIdx = file.name.lastIndexOf('.')
    const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : ''
    if (!ACCEPTED_EXTENSIONS.includes(ext)) {
      setErrorMessage(`Please upload one of: ${ACCEPTED_EXTENSIONS.join(', ')}`)
      return
    }

    setErrorMessage('')
    setIsUploading(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const res = await fetch(`${API_BASE}/api/upload-code`, {
        method: 'POST',
        body: formData,
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Could not extract text from file.')
      const extracted = data.code || ''
      setUploadedFilename(data.filename || file.name)
      debugSkipDebounceRef.current = true
      setCode(extracted)
      setInputMode('code')
      if (extracted.trim()) {
        await runDebugCheck(extracted, programmingLanguage)
      }
    } catch (err) {
      setErrorMessage(err.message || 'File upload failed. Check that the backend is running.')
    } finally {
      setIsUploading(false)
    }
  }

  const launchLearnCode = async (effectiveMode, codeToSimulate) => {
    setErrorMessage('')
    setIsLoadingLesson(true)
    stopPlayback()

    try {
      const res = await fetch(`${API_BASE}/api/learn-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: effectiveMode,
          topic_name: effectiveMode === 'topic' ? topicName.trim() : '',
          code: effectiveMode === 'code' ? codeToSimulate : '',
          language: programmingLanguage,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Could not build 3D lesson.')

      const cleanCodeLines = (data.code_walkthrough?.steps || []).map((s) => s.code_line).join('\n')
      const hadAutoDebugFixes = Boolean(
        effectiveMode === 'code' &&
          debugResult?.sourceCode === code &&
          debugResult?.has_bugs,
      )
      const preparedLesson = {
        ...data,
        was_auto_corrected: data.was_auto_corrected || hadAutoDebugFixes,
        correction_summary:
          data.correction_summary || (hadAutoDebugFixes ? debugResult.summary : ''),
        corrected_code: data.corrected_code || codeToSimulate,
        rawCode: data.corrected_code || cleanCodeLines || codeToSimulate,
        language: programmingLanguage,
      }

      setLesson(preparedLesson)
      setStage(data.daily_life_analogy?.steps?.length ? 'analogy' : 'walkthrough')
      setAnalogyIdx(0)
      setWalkIdx(0)
      setVideoCompleted(false)
      setIsPlaying(true)
      onLessonReady?.(preparedLesson)
    } catch (err) {
      setErrorMessage(err.message || 'Could not reach http://localhost:8000.')
    } finally {
      setIsLoadingLesson(false)
    }
  }

  const handleStartLesson = async (e) => {
    e.preventDefault()

    const effectiveMode =
      inputMode === 'topic' && topicName.trim()
        ? 'topic'
        : code.trim()
          ? 'code'
          : topicName.trim()
            ? 'topic'
            : null

    if (!effectiveMode) {
      setErrorMessage('Enter a topic, paste code, or upload a file to start your 3D lesson.')
      return
    }

    setErrorMessage('')

    if (effectiveMode === 'topic') {
      await launchLearnCode('topic', '')
      return
    }

    // Run /api/debug-code immediately if this code hasn't been checked yet cleanly
    let activeDebug =
      debugResult &&
      debugResult.sourceCode === code &&
      debugResult.language === programmingLanguage
        ? debugResult
        : null

    if (!activeDebug) {
      activeDebug = await runDebugCheck(code, programmingLanguage)
      // Stay cleanly on the input page first whenever bugs are found so user inspects highlighted diff!
      if (activeDebug?.has_bugs) {
        return
      }
    }

    const codeFor3D = activeDebug?.has_bugs ? activeDebug.corrected_code : code
    await launchLearnCode('code', codeFor3D)
  }

  const handleCopyCorrected = async () => {
    if (!debugResult?.corrected_code) return
    try {
      await navigator.clipboard.writeText(debugResult.corrected_code)
      setCopiedCorrected(true)
      setTimeout(() => setCopiedCorrected(false), 1800)
    } catch {
      // Ignore clipboard failures
    }
  }

  const fixesByCorrectedLine = useMemo(() => {
    const map = {}
    ;(debugResult?.fixes || []).forEach((fix) => {
      if (fix.line_number) map[fix.line_number] = fix
    })
    return map
  }, [debugResult])

  const buggyOriginalTextSet = useMemo(() => {
    const set = new Set()
    ;(debugResult?.fixes || []).forEach((fix) => {
      const orig = String(fix.original_line || '').trim()
      if (orig && !orig.startsWith('(missing')) {
        set.add(orig)
      }
    })
    return set
  }, [debugResult])

  const handlePlayPause = () => {
    if (!lesson) return
    if (isPlaying) {
      stopPlayback()
    } else {
      if (stage === 'walkthrough' && walkIdx >= walkSteps.length - 1 && videoCompleted) {
        setStage(analogySteps.length ? 'analogy' : 'walkthrough')
        setAnalogyIdx(0)
        setWalkIdx(0)
        setVideoCompleted(false)
      }
      setIsPlaying(true)
    }
  }

  const handleReplay = () => {
    if (!lesson) return
    stopPlayback()
    setStage(analogySteps.length ? 'analogy' : 'walkthrough')
    setAnalogyIdx(0)
    setWalkIdx(0)
    setVideoCompleted(false)
    setTimeout(() => setIsPlaying(true), 60)
  }

  const handleSkipToWalkthrough = () => {
    stopPlayback()
    setStage('walkthrough')
    setWalkIdx(0)
    setTimeout(() => setIsPlaying(true), 60)
  }

  // -------------------------------------------------------------------------
  // INPUT PANEL (3 Ways to Start + Live Side-by-Side Auto-Debugger)
  // -------------------------------------------------------------------------
  if (!lesson) {
    const showDiffComparison = Boolean(inputMode === 'code' && debugResult?.has_bugs)

    return (
      <section
        className={`mx-auto px-4 sm:px-6 py-8 transition-all ${
          showDiffComparison ? 'max-w-6xl' : 'max-w-5xl'
        }`}
      >
        <div className="mb-6">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-orange-500">
            <Sparkles className="w-3.5 h-3.5" />
            Step 1 — Start Learning
          </span>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 mt-1">
            Choose How You Want to Learn
          </h1>
          <p className="text-sm sm:text-base text-slate-600 mt-1">
            Type any CS topic, paste your own code, or drop a file. We&apos;ll start with an everyday
            3D example, then walk through every single line of code.
          </p>
        </div>

        <form
          onSubmit={handleStartLesson}
          className="rounded-3xl border border-slate-200/80 bg-white/90 shadow-studio backdrop-blur-xl p-6 space-y-6"
        >
          {/* Prominent Programming Language Selector */}
          <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <label
                htmlFor="programming-language-select"
                className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5"
              >
                <Code2 className="w-4 h-4 text-orange-500" />
                Programming Language
              </label>
              <p className="text-xs text-slate-500 mt-0.5">
                Choose a language for generated topic examples or line-by-line code mapping.
              </p>
            </div>

            <select
              id="programming-language-select"
              value={programmingLanguage}
              onChange={(e) => setProgrammingLanguage(e.target.value)}
              className="sm:w-52 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500/35 cursor-pointer"
            >
              {PROGRAMMING_LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </div>

          {/* Way 1: Enter a Topic / Concept */}
          <div
            className={`rounded-2xl border p-4 transition ${
              inputMode === 'topic'
                ? 'border-orange-400 bg-orange-50/40'
                : 'border-slate-200/80 bg-slate-50/60'
            }`}
          >
            <label
              htmlFor="topic-input"
              className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5 mb-2"
            >
              <BookOpen className="w-3.5 h-3.5 text-orange-500" />
              1. Enter a Topic or Concept
            </label>
            <input
              id="topic-input"
              type="text"
              value={topicName}
              onFocus={() => setInputMode('topic')}
              onChange={(e) => {
                setTopicName(e.target.value)
                setInputMode('topic')
              }}
              placeholder="e.g., Singly Linked List Insertion, Binary Search, or Factorial Recursion"
              className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500/35"
            />
          </div>

          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200" />
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">or</span>
            <div className="h-px flex-1 bg-slate-200" />
          </div>

          {/* Way 2 + Way 3: Code Textarea & File Upload */}
          <div
            className={`rounded-2xl border p-4 space-y-4 transition ${
              inputMode === 'code'
                ? 'border-sky-400 bg-sky-50/35'
                : 'border-slate-200/80 bg-slate-50/60'
            }`}
          >
            {/* Way 3: Drag-and-Drop File Upload */}
            <div
              onDragOver={(e) => {
                e.preventDefault()
                setIsDragging(true)
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault()
                setIsDragging(false)
                handleFileUpload(e.dataTransfer.files?.[0])
              }}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click()
              }}
              className={`rounded-2xl border-2 border-dashed p-4 text-center transition cursor-pointer ${
                isDragging
                  ? 'border-orange-500 bg-orange-50/80'
                  : 'border-slate-300 hover:border-orange-400 bg-white/80'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_EXTENSIONS.join(',')}
                className="hidden"
                onChange={(e) => {
                  handleFileUpload(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
              <div className="flex flex-col items-center gap-1">
                {isUploading ? (
                  <Loader2 className="w-5 h-5 text-orange-500 animate-spin" />
                ) : (
                  <UploadCloud className="w-5 h-5 text-orange-500" />
                )}
                <p className="text-sm font-bold text-slate-800">
                  {isUploading
                    ? 'Extracting code from file...'
                    : '3. Drag & drop a file here, or click to upload'}
                </p>
                <p className="text-xs text-slate-500">
                  Supports .pdf, .docx, .txt, .c, .cpp, .java, .py
                  {uploadedFilename ? ` • Loaded: ${uploadedFilename}` : ''}
                </p>
              </div>
            </div>

            {/* Way 2: Paste or Type Code */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <label
                  htmlFor="code-textarea"
                  className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5"
                >
                  <FileCode2 className="w-3.5 h-3.5 text-sky-600" />
                  2. Paste or Type Your Code
                </label>
                <div className="flex items-center gap-3">
                  {isDebugging && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-800 text-[11px] font-bold">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Scanning for syntax &amp; memory bugs...
                    </span>
                  )}
                  {!isDebugging && debugResult && !debugResult.has_bugs && inputMode === 'code' && code.trim() && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-800 text-[11px] font-bold">
                      <CheckCircle2 className="w-3 h-3" />
                      Ready for 3D
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setCode(SAMPLE_CODE)
                      setInputMode('code')
                      setUploadedFilename('')
                      setDebugResult(null)
                      setErrorMessage('')
                    }}
                    className="text-xs font-bold text-orange-500 hover:text-orange-600 hover:underline cursor-pointer"
                  >
                    Load Sample Code
                  </button>
                </div>
              </div>

              <textarea
                id="code-textarea"
                rows={showDiffComparison ? 5 : 7}
                value={code}
                onFocus={() => setInputMode('code')}
                onChange={(e) => {
                  setCode(e.target.value)
                  setInputMode('code')
                }}
                placeholder="Paste your C, Python, or Java code here..."
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/35"
              />
            </div>

            {/* Stay-on-Input Side-by-Side Auto-Debugger Comparison */}
            {showDiffComparison && (
              <div className="pop-in rounded-2xl border border-emerald-300/90 bg-white/95 shadow-studio p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
                  <div className="space-y-0.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-700">
                      <Wrench className="w-3.5 h-3.5 text-emerald-600" />
                      Auto-Debugger Fixed {debugResult.fixes?.length || 1} Issue
                      {(debugResult.fixes?.length || 1) === 1 ? '' : 's'} Before 3D Simulation
                    </span>
                    <p className="text-xs sm:text-sm font-medium text-slate-700">
                      {debugResult.summary}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleCopyCorrected}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold transition cursor-pointer shrink-0"
                  >
                    {copiedCorrected ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        Copied!
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy Corrected Code
                      </>
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Left Column: Your Input Code */}
                  <div className="rounded-2xl border border-rose-200 bg-slate-50/70 overflow-hidden">
                    <div className="px-4 py-2 bg-rose-50 border-b border-rose-200 flex items-center justify-between">
                      <span className="text-xs font-extrabold uppercase tracking-wider text-rose-800 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                        Your Input Code
                      </span>
                      <span className="text-[11px] font-semibold text-rose-600">
                        Original
                      </span>
                    </div>
                    <div className="p-2 font-mono text-xs overflow-x-auto divide-y divide-slate-100">
                      {code.split('\n').map((origLine, i) => {
                        const isBugLine = buggyOriginalTextSet.has(origLine.trim())
                        return (
                          <div
                            key={`orig-${i + 1}`}
                            className={`px-2.5 py-1.5 flex items-start gap-2.5 ${
                              isBugLine
                                ? 'bg-rose-500/12 border-l-4 border-rose-400 text-rose-950 font-semibold'
                                : 'text-slate-700'
                            }`}
                          >
                            <span className="w-6 text-right text-[10px] font-bold text-slate-400 select-none shrink-0 pt-0.5">
                              {i + 1}
                            </span>
                            <pre className="whitespace-pre font-mono leading-relaxed">
                              {origLine || ' '}
                            </pre>
                          </div>
                        )
                      })}
                    </div>
                  </div>

                  {/* Right Column: Auto-Corrected Code with Emerald Highlight & Bug Badges */}
                  <div className="rounded-2xl border border-emerald-300 bg-white overflow-hidden">
                    <div className="px-4 py-2 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between">
                      <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        Auto-Corrected Code
                      </span>
                      <span className="text-[11px] font-semibold text-emerald-700">
                        Highlighted Fixes Ready
                      </span>
                    </div>
                    <div className="p-2 font-mono text-xs overflow-x-auto divide-y divide-slate-100">
                      {(debugResult.corrected_code || '').split('\n').map((corrLine, i) => {
                        const lnNum = i + 1
                        const fix = fixesByCorrectedLine[lnNum]
                        const isLogicMemory = fix?.bug_type === 'logic_memory'
                        return (
                          <div
                            key={`corr-${lnNum}`}
                            className={`px-2.5 py-1.5 ${
                              fix
                                ? 'bg-emerald-500/15 border-l-4 border-emerald-500'
                                : 'text-slate-700'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2.5 min-w-0">
                                <span
                                  className={`w-6 text-right text-[10px] font-bold select-none shrink-0 pt-0.5 ${
                                    fix ? 'text-emerald-700' : 'text-slate-400'
                                  }`}
                                >
                                  {lnNum}
                                </span>
                                <pre
                                  className={`whitespace-pre font-mono leading-relaxed ${
                                    fix ? 'text-emerald-950 font-bold' : 'text-slate-700'
                                  }`}
                                >
                                  {corrLine || ' '}
                                </pre>
                              </div>
                              {fix && (
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider shrink-0 ${
                                    isLogicMemory
                                      ? 'bg-orange-500 text-white'
                                      : 'bg-emerald-600 text-white'
                                  }`}
                                >
                                  {isLogicMemory ? 'MEMORY/LOGIC FIX' : 'SYNTAX FIX'}
                                </span>
                              )}
                            </div>
                            {fix?.reason && (
                              <p className="mt-1 ml-8 font-sans text-[11px] font-medium text-emerald-900 leading-snug">
                                {fix.reason}
                              </p>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {errorMessage && (
            <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs font-semibold text-rose-700">
              {errorMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={isLoadingLesson || isDebugging || (!topicName.trim() && !code.trim())}
            className="w-full inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-2xl bg-orange-500 hover:bg-orange-600 disabled:opacity-55 disabled:cursor-not-allowed text-white font-bold text-base shadow-coral transition-all cursor-pointer"
          >
            {isDebugging ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                Scanning for syntax &amp; memory bugs...
              </>
            ) : isLoadingLesson ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                Creating Your 2-Part 3D Lesson...
              </>
            ) : showDiffComparison ? (
              <>
                <span>Continue to Learn 3D</span>
                <ArrowRight className="w-5 h-5" />
              </>
            ) : (
              <>
                <Play className="w-5 h-5 fill-current" />
                Start to Learn 3D
              </>
            )}
          </button>
        </form>
      </section>
    )
  }

  // -------------------------------------------------------------------------
  // SEQUENTIAL 2-PART 3D VIDEO PLAYER
  // -------------------------------------------------------------------------
  const isAnalogyStage = stage === 'analogy'

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      {/* Lesson Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={() => {
              stopPlayback()
              setLesson(null)
              setVideoCompleted(false)
            }}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-orange-600 mb-1 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Input
          </button>
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider ${
                isAnalogyStage ? 'bg-orange-500 text-white' : 'bg-sky-600 text-white'
              }`}
            >
              {isAnalogyStage ? 'Part 1: Real-Life Example' : 'Part 2: Line-by-Line Code'}
            </span>
            {lesson.language && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold border border-slate-200 bg-white/90 text-slate-700">
                {lesson.language}
              </span>
            )}
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
              {isAnalogyStage
                ? lesson.daily_life_analogy?.analogy_title
                : lesson.code_walkthrough?.concept_title}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {isAnalogyStage && (
            <button
              type="button"
              onClick={handleSkipToWalkthrough}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-slate-200 bg-white/90 hover:bg-slate-50 text-xs font-bold text-slate-700 shadow-sm cursor-pointer"
            >
              <FastForward className="w-3.5 h-3.5 text-orange-500" />
              Skip to Code Walkthrough
            </button>
          )}

          {videoCompleted && (
            <button
              type="button"
              onClick={() => {
                stopPlayback()
                onGoToTeach?.(lesson)
              }}
              className="pop-in inline-flex items-center gap-2.5 px-6 py-3 rounded-full bg-orange-500 hover:bg-orange-600 text-white font-bold text-sm sm:text-base shadow-coral ring-4 ring-orange-500/25 transition-all hover:scale-105 cursor-pointer"
            >
              <span>Start Teaching</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Stage 1 (Daily-Life Example) OR Stage 2 (Line-by-Line Code Walkthrough) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left / Center 3D Studio Canvas + Video Scrubber */}
        <div className="lg:col-span-7 space-y-4">
          {isAnalogyStage ? (
            <UniversalScene3D
              renderMode="analogy"
              items={activeAnalogyStep?.objects || []}
              links={activeAnalogyStep?.links || []}
              activeId={activeAnalogyStep?.active_id}
              statusBadgeText={`Part 1 (Step ${analogyIdx + 1} of ${analogySteps.length}) • Everyday Example`}
            />
          ) : (
            <UniversalScene3D
              renderMode="memory"
              stackFrames={activeWalkStep?.stack_frames || []}
              heapObjects={activeWalkStep?.heap_objects || []}
              referenceWires={activeWalkStep?.reference_wires || []}
              structureLinks={activeWalkStep?.structure_links || []}
              activeId={activeWalkStep?.active_target_id}
              statusBadgeText={`Part 2 (Step ${walkIdx + 1}/${walkSteps.length} • Line ${activeWalkStep?.line_number || 1}) • Stack & Heap Map`}
            />
          )}

          {/* Video Control Bar + 2-Part Timeline Scrubber */}
          <div className="rounded-3xl border border-slate-200/80 bg-white/90 shadow-studio p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePlayPause}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold shadow-sm transition cursor-pointer"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="w-3.5 h-3.5 fill-current" />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Play
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleReplay}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Replay
                </button>

                <button
                  type="button"
                  onClick={() => setIsMuted((m) => !m)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border text-xs font-bold transition cursor-pointer ${
                    isMuted
                      ? 'bg-rose-50 border-rose-200 text-rose-600'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {isMuted ? (
                    <>
                      <VolumeX className="w-3.5 h-3.5" />
                      Muted
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-3.5 h-3.5 text-orange-500" />
                      Voice On
                    </>
                  )}
                </button>
              </div>

              <span className="text-xs font-mono font-bold text-slate-500">
                {isAnalogyStage
                  ? `Part 1: ${analogyIdx + 1}/${analogySteps.length}`
                  : `Part 2: Step ${walkIdx + 1}/${walkSteps.length} (Line ${activeWalkStep?.line_number || 1})`}
              </span>
            </div>

            {/* Dual-stage visual timeline scrubber */}
            <div className="grid grid-cols-12 gap-2 items-center">
              {/* Part 1 Segment */}
              <div className="col-span-4 space-y-1">
                <span className="block text-[10px] font-bold text-orange-600 truncate">
                  Part 1: Real-Life Example
                </span>
                <div className="flex items-center gap-1">
                  {analogySteps.map((st, idx) => (
                    <button
                      key={st.step_number}
                      type="button"
                      onClick={() => {
                        stopPlayback()
                        setStage('analogy')
                        setAnalogyIdx(idx)
                      }}
                      className={`h-2.5 flex-1 rounded-full transition cursor-pointer ${
                        isAnalogyStage && idx === analogyIdx
                          ? 'bg-orange-500 ring-2 ring-orange-500/30'
                          : !isAnalogyStage || idx < analogyIdx
                            ? 'bg-orange-300'
                            : 'bg-slate-200'
                      }`}
                    />
                  ))}
                </div>
              </div>

              {/* Part 2 Segment */}
              <div className="col-span-8 space-y-1">
                <span className="block text-[10px] font-bold text-sky-600 truncate">
                  Part 2: Memory Mapping Steps 1 to {walkSteps.length}
                </span>
                <div className="flex items-center gap-1">
                  {walkSteps.map((st, idx) => (
                    <button
                      key={st.step_number}
                      type="button"
                      onClick={() => {
                        stopPlayback()
                        setStage('walkthrough')
                        setWalkIdx(idx)
                        if (idx === walkSteps.length - 1) setVideoCompleted(true)
                      }}
                      title={`Line ${st.line_number}: ${st.code_line}`}
                      className={`h-2.5 flex-1 rounded-full transition cursor-pointer ${
                        !isAnalogyStage && idx === walkIdx
                          ? 'bg-sky-600 ring-2 ring-sky-500/30'
                          : !isAnalogyStage && idx < walkIdx
                            ? 'bg-sky-400'
                            : 'bg-slate-200'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Stage-Specific Side Panel */}
        <div className="lg:col-span-5 space-y-4">
          {/* In Stage 2, show Pop-up Code Line Card + Highlighted Full Program */}
          {!isAnalogyStage && activeWalkStep && (
            <>
              <div
                key={`popup-line-${activeWalkStep.line_number}`}
                className="pop-in rounded-3xl border border-orange-200 bg-white/95 shadow-studio p-5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-orange-500 text-white text-[11px] font-bold">
                    Line {activeWalkStep.line_number}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-400">
                    Active Line
                  </span>
                </div>
                <div className="rounded-2xl bg-slate-900 text-amber-200 px-4 py-3 font-mono text-sm overflow-x-auto">
                  <span className="text-slate-400 mr-2 select-none">
                    Line {activeWalkStep.line_number}:
                  </span>
                  <span>{activeWalkStep.code_line || ' '}</span>
                </div>
              </div>
            </>
          )}

          {/* Voice Narration Caption Box */}
          <div className="rounded-3xl border border-slate-200/80 bg-white/90 shadow-studio p-5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-sky-600 flex items-center gap-1.5">
                <Volume2 className="w-4 h-4 text-orange-500" />
                AI Study Buddy Narration
              </span>
              {isPlaying && !isMuted && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-orange-500">
                  <span className="w-2 h-2 rounded-full bg-orange-500 animate-ping" />
                  Speaking...
                </span>
              )}
            </div>
            <p className="text-base leading-relaxed text-slate-700 font-medium">
              {isAnalogyStage
                ? activeAnalogyStep?.caption
                : activeWalkStep?.plain_explanation}
            </p>
          </div>

          {/* Code Panel (Stage 2) showing auto-correction notice + corrected code steps */}
          {!isAnalogyStage && (
            <div className="space-y-3">
              {lesson.was_auto_corrected && (
                <div className="rounded-2xl border border-amber-300 bg-amber-50/95 px-4 py-3 text-xs text-amber-900 shadow-sm space-y-1">
                  <p className="font-extrabold flex items-center gap-1.5 text-amber-800">
                    <Sparkles className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                    Auto-Corrected Code: {lesson.correction_summary || 'Fixed minor syntax issues cleanly.'}
                  </p>
                  {lesson.corrected_code && (
                    <pre className="rounded-xl bg-slate-900 text-amber-200 px-3 py-2 font-mono text-[11px] overflow-x-auto leading-relaxed mt-1">
                      {lesson.corrected_code}
                    </pre>
                  )}
                </div>
              )}

              <div className="rounded-3xl border border-slate-200/80 bg-white/88 shadow-studio p-4 space-y-1.5 max-h-64 overflow-y-auto">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1 mb-1">
                  Full Program ({walkSteps.length} Executed Lines)
                </p>
                {walkSteps.map((st, idx) => (
                  <button
                    key={st.step_number}
                    type="button"
                    onClick={() => {
                      stopPlayback()
                      setWalkIdx(idx)
                      if (idx === walkSteps.length - 1) setVideoCompleted(true)
                    }}
                    className={`w-full text-left px-3 py-1.5 rounded-xl font-mono text-xs transition flex items-center gap-2.5 cursor-pointer ${
                      st.line_number === activeWalkStep?.line_number
                        ? 'bg-orange-50 border border-orange-300 text-orange-700 font-bold'
                        : 'hover:bg-slate-50 text-slate-600'
                    }`}
                  >
                    <span className="text-[10px] font-bold text-slate-400 w-6 shrink-0">
                      {st.line_number}:
                    </span>
                    <span className="truncate">{st.code_line || '(blank line)'}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
