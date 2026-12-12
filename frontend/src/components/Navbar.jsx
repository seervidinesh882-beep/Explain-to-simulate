import React from 'react'
import { Sparkles } from 'lucide-react'

const NAV_LINKS = [
  { id: 'home', label: 'Home' },
  { id: 'learn', label: 'Start Learning' },
  { id: 'teach', label: 'Start Teaching' },
  { id: 'flashcards', label: 'Flashcards' },
  { id: 'roi', label: 'Exam ROI' },
]

export default function Navbar({ activePage, onNavigate, flashcardCount = 0 }) {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/82 backdrop-blur-xl">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        {/* Left: Brand Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="flex items-center gap-2.5 shrink-0 cursor-pointer group"
        >
          <span className="text-xl font-extrabold tracking-tight text-slate-900">explain.3d</span>
          <span className="w-2.5 h-2.5 rounded-full bg-orange-500 shadow-[0_0_12px_rgba(249,115,22,0.9)] group-hover:scale-125 transition-transform" />
        </button>

        {/* Center: Navigation Links */}
        <nav
          aria-label="Primary Navigation"
          className="hidden md:flex items-center gap-1 p-1 rounded-full border border-slate-200/80 bg-slate-50/90"
        >
          {NAV_LINKS.map((link) => {
            const isActive = activePage === link.id
            return (
              <button
                key={link.id}
                type="button"
                onClick={() => onNavigate(link.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                  isActive
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                }`}
              >
                <span>{link.label}</span>
                {link.id === 'flashcards' && flashcardCount > 0 && (
                  <span
                    className={`px-1.5 py-0.5 text-[10px] rounded-full font-bold ${
                      isActive ? 'bg-orange-500 text-white' : 'bg-orange-100 text-orange-700'
                    }`}
                  >
                    {flashcardCount}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        {/* Right: Code Crafters Badge */}
        <div className="flex items-center shrink-0">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border border-slate-200/80 bg-white/90 text-slate-700 shadow-sm">
            <Sparkles className="w-3.5 h-3.5 text-orange-500" />
            Code Crafters
          </span>
        </div>
      </div>

      {/* Mobile Navigation Row */}
      <div className="md:hidden px-4 pb-2.5 flex items-center gap-1 overflow-x-auto">
        {NAV_LINKS.map((link) => {
          const isActive = activePage === link.id
          return (
            <button
              key={link.id}
              type="button"
              onClick={() => onNavigate(link.id)}
              className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition ${
                isActive
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              {link.label}
              {link.id === 'flashcards' && flashcardCount > 0 ? ` (${flashcardCount})` : ''}
            </button>
          )
        })}
      </div>
    </header>
  )
}
