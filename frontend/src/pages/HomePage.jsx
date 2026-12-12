import React from 'react'
import { ArrowRight, BarChart3, Sparkles } from 'lucide-react'
import StudyBuddyCanvas from '../components/three/StudyBuddyCanvas'

export default function HomePage({ onStartLearning, onOpenExamRoi }) {
  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8 lg:py-12">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        {/* Left Column: Welcome Copy + ONLY "Start Learning" Primary CTA + Exam ROI Link */}
        <div className="lg:col-span-5 space-y-6">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-orange-500/12 border border-orange-500/25 text-orange-600 text-xs font-bold tracking-wide">
            <Sparkles className="w-3.5 h-3.5" />
            Hi! I&apos;m your AI Study Buddy
          </div>

          <h1 className="text-4xl sm:text-5xl xl:text-[54px] font-extrabold tracking-tight leading-[1.06] text-slate-900">
            Learn Any Code in{' '}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-orange-500 via-amber-500 to-sky-500">
              3D
            </span>
          </h1>

          <p className="text-base sm:text-lg leading-relaxed text-slate-600 max-w-lg">
            Enter a topic, paste your own code, or drop a file. Watch a real-life 3D example
            followed by a line-by-line 3D walkthrough—then explain it back to your AI classmate.
          </p>

          <div className="flex flex-wrap items-center gap-5 pt-2">
            <button
              type="button"
              onClick={onStartLearning}
              className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-full bg-orange-500 hover:bg-orange-600 text-white font-bold text-base shadow-coral transition-all hover:-translate-y-0.5 cursor-pointer"
            >
              <span>Start Learning</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onOpenExamRoi}
              className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-600 hover:text-orange-600 transition cursor-pointer"
            >
              <BarChart3 className="w-4 h-4 text-sky-600" />
              <span>Exam ROI</span>
            </button>
          </div>
        </div>

        {/* Right Column: Shared PeerBot3D + Orbiting Concept Badges */}
        <div className="lg:col-span-7">
          <StudyBuddyCanvas />
        </div>
      </div>
    </section>
  )
}
