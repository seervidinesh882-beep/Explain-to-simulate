import React, { useEffect, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Loader2, Search } from 'lucide-react'

const API_BASE = 'http://localhost:8000'

export default function ExamRoiPage() {
  const [subjectCode, setSubjectCode] = useState('BCS304')
  const [concepts, setConcepts] = useState([])
  const [isLoading, setIsLoading] = useState(false)

  const analyzePyqs = async (codeToQuery) => {
    const cleanCode = (codeToQuery || '').trim().toUpperCase()
    if (!cleanCode) return
    setIsLoading(true)
    try {
      const res = await fetch(`${API_BASE}/api/exam-roi`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject_code: cleanCode }),
      })
      if (!res.ok) throw new Error('Failed to fetch Exam ROI')
      const data = await res.json()
      setConcepts(Array.isArray(data.concepts) ? data.concepts : [])
    } catch {
      setConcepts([])
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    analyzePyqs('BCS304')
  }, [])

  const handleSubmit = (e) => {
    e.preventDefault()
    analyzePyqs(subjectCode)
  }

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <form
        onSubmit={handleSubmit}
        className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 rounded-3xl border border-slate-200/80 bg-white/88 shadow-studio p-4"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={subjectCode}
            onChange={(e) => setSubjectCode(e.target.value)}
            placeholder="Enter VTU Subject Code, e.g. BCS304"
            aria-label="Enter VTU Subject Code, e.g. BCS304"
            className="w-full rounded-2xl border border-slate-200 bg-white pl-10 pr-4 py-3 text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500/35"
          />
        </div>

        <button
          type="submit"
          disabled={isLoading || !subjectCode.trim()}
          className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-orange-500 hover:bg-orange-600 disabled:opacity-55 text-white font-bold text-sm shadow-coral transition cursor-pointer shrink-0"
        >
          {isLoading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Analyzing...
            </>
          ) : (
            <span>Analyze 5-Year PYQs</span>
          )}
        </button>
      </form>

      <div className="rounded-3xl border border-slate-200/80 bg-white/90 shadow-studio p-5 sm:p-6">
        <div className="w-full h-[430px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={concepts}
              margin={{ top: 16, right: 20, left: 0, bottom: 80 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="concept"
                interval={0}
                angle={-22}
                textAnchor="end"
                height={88}
                tick={{ fill: '#334155', fontSize: 11, fontWeight: 600 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                domain={[0, 100]}
                unit="%"
                tick={{ fill: '#64748B', fontSize: 12, fontWeight: 600 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                formatter={(value) => [`${value}%`, 'Repeat Rate']}
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  borderColor: '#E2E8F0',
                  borderRadius: '14px',
                  fontSize: '12px',
                  color: '#0F172A',
                }}
              />
              <Bar dataKey="repeat_percentage" radius={[10, 10, 0, 0]} maxBarSize={56}>
                {concepts.map((entry, idx) => (
                  <Cell
                    key={`${entry.concept}-${idx}`}
                    fill={
                      entry.repeat_percentage >= 85
                        ? '#F97316'
                        : entry.repeat_percentage >= 75
                          ? '#0284C7'
                          : '#4F46E5'
                    }
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  )
}
