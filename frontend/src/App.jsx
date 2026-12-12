import React, { useCallback, useEffect, useState } from 'react'
import Navbar from './components/Navbar'
import HomePage from './pages/HomePage'
import StartLearningPage from './pages/StartLearningPage'
import StartTeachingPage from './pages/StartTeachingPage'
import FlashcardsPage from './pages/FlashcardsPage'
import ExamRoiPage from './pages/ExamRoiPage'

const FLASHCARDS_STORAGE_KEY = 'explain3d_flashcards_v3'

export default function App() {
  const [activePage, setActivePage] = useState('home')
  const [learnedLesson, setLearnedLesson] = useState(null)

  const [flashcards, setFlashcards] = useState(() => {
    try {
      const raw = localStorage.getItem(FLASHCARDS_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) return parsed
      }
    } catch {
      // Ignore storage read errors
    }
    return []
  })

  useEffect(() => {
    try {
      localStorage.setItem(FLASHCARDS_STORAGE_KEY, JSON.stringify(flashcards))
    } catch {
      // Ignore storage write errors
    }
  }, [flashcards])

  const handleSaveFlashcard = useCallback((card) => {
    if (!card?.concept_title) return
    setFlashcards((prev) => {
      const existingIdx = prev.findIndex(
        (item) =>
          item.concept_title === card.concept_title &&
          item.code_snippet === card.code_snippet,
      )
      const entry = {
        id: existingIdx >= 0 ? prev[existingIdx].id : `fc-${Date.now()}`,
        concept_title: card.concept_title,
        bullet_points: card.bullet_points || [],
        code_snippet: card.code_snippet || '',
        mistake_made: card.mistake_made || '',
        q1_summary: card.q1_summary || null,
        q2_summary: card.q2_summary || null,
        savedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      }
      if (existingIdx >= 0) {
        const next = [...prev]
        next.splice(existingIdx, 1)
        return [entry, ...next]
      }
      return [entry, ...prev]
    })
  }, [])

  const handleDeleteCard = useCallback((id) => {
    setFlashcards((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const handleClearAllCards = useCallback(() => {
    setFlashcards([])
  }, [])

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar
        activePage={activePage}
        onNavigate={setActivePage}
        flashcardCount={flashcards.length}
      />

      <main className="flex-1">
        {activePage === 'home' && (
          <HomePage
            onStartLearning={() => setActivePage('learn')}
            onOpenExamRoi={() => setActivePage('roi')}
          />
        )}

        {activePage === 'learn' && (
          <StartLearningPage
            onLessonReady={(lessonWithCode) => setLearnedLesson(lessonWithCode)}
            onGoToTeach={(lessonWithCode) => {
              setLearnedLesson(lessonWithCode)
              setActivePage('teach')
            }}
          />
        )}

        {activePage === 'teach' && (
          <StartTeachingPage
            learnedLesson={learnedLesson}
            onGoToLearn={() => setActivePage('learn')}
            onSaveFlashcard={handleSaveFlashcard}
            onGoToFlashcards={() => setActivePage('flashcards')}
          />
        )}

        {activePage === 'flashcards' && (
          <FlashcardsPage
            flashcards={flashcards}
            onDeleteCard={handleDeleteCard}
            onClearAll={handleClearAllCards}
            onGoToLearn={() => setActivePage('learn')}
          />
        )}

        {activePage === 'roi' && <ExamRoiPage />}
      </main>
    </div>
  )
}
