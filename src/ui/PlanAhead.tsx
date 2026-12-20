import { useMemo, useState } from 'react'
import { homeCourse, plannerCourses } from '../state/forecast'
import { nineChoices } from '../state/round'
import { useStore } from '../state/store'
import { GamePlan, PlanBoundary } from './GamePlan'
import { ChevronRight } from './icons'

/** What you last looked at, kept while the app is open. */
let picked: { courseId?: string; order?: string; tee?: string } = {}

/** The Caddy tab's card for planning a round before you tee off. */
export function PlanAheadCard({ onOpen }: { onOpen: () => void }) {
  const { data } = useStore()
  const course = useMemo(() => homeCourse(data), [data])
  if (!course) return null
  return (
    <button className="card plan-card" onClick={onOpen} aria-label="Game plan: how to play each hole. Open it.">
      <span className="card-head">
        <span className="card-title">Game plan</span>
        <ChevronRight size={16} />
      </span>
      <span className="secondary">How to play each hole, from your bag, your misses and the hazards you mapped.</span>
    </button>
  )
}

/** The game plan for any course you can play, with the nines and tees to pick. */
export function PlanAheadScreen({ onBack }: { onBack: () => void }) {
  const { data } = useStore()
  const courses = useMemo(() => plannerCourses(data), [data])
  // Start from the last round played, else the course played most.
  const last = data.rounds.find((r) => courses.some((c) => c.id === r.courseId))
  const [courseId, setCourseId] = useState(picked.courseId ?? last?.courseId ?? homeCourse(data)?.id ?? '')
  const course = courses.find((c) => c.id === courseId) ?? courses[0]
  const orders = useMemo(() => (course ? nineChoices(course.nines.map((n) => n.name)) : []), [course])
  const sameCourse = last?.courseId === course?.id
  const [order, setOrder] = useState(picked.order ?? (sameCourse ? last?.nineOrder.join(',') : undefined) ?? '0,1')
  const [tee, setTee] = useState(picked.tee ?? (sameCourse ? last?.tee : undefined) ?? '')
  if (!course) return null
  const orderValue = orders.some((o) => o.v === order) ? order : (orders[0]?.v ?? '0')
  const teeValue = course.tees.includes(tee) ? tee : (course.tees[1] ?? course.tees[0] ?? '')
  const keep = (p: Partial<typeof picked>) => (picked = { courseId: course.id, order: orderValue, tee: teeValue, ...p })

  const controls = (
    <div className="group">
      {courses.length > 1 && (
        <label className="row-item">
          <span>Course</span>
          <select value={course.id} onChange={(e) => { setCourseId(e.target.value); keep({ courseId: e.target.value }) }}>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      )}
      {orders.length > 1 && (
        <label className="row-item">
          <span>Holes</span>
          <select value={orderValue} onChange={(e) => { setOrder(e.target.value); keep({ order: e.target.value }) }}>
            {orders.some((o) => o.group === 18) && (
              <optgroup label="18 holes">
                {orders.filter((o) => o.group === 18).map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
              </optgroup>
            )}
            <optgroup label="9 holes">
              {orders.filter((o) => o.group === 9).map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
            </optgroup>
          </select>
        </label>
      )}
      <label className="row-item">
        <span>Tees</span>
        <select value={teeValue} onChange={(e) => { setTee(e.target.value); keep({ tee: e.target.value }) }}>
          {course.tees.map((t) => <option key={t}>{t}</option>)}
        </select>
      </label>
    </div>
  )

  return (
    <PlanBoundary onBack={onBack}>
      <GamePlan
        key={`${course.id}-${orderValue}-${teeValue}`}
        course={course}
        nineOrder={orderValue.split(',').map(Number)}
        tee={teeValue}
        onBack={onBack}
        backLabel="Caddy"
        controls={controls}
      />
    </PlanBoundary>
  )
}
