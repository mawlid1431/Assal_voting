import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import { useRealtimeData } from './useRealtimeData'
import { playEndAlarm, playFinalMinuteAlarm, playStartAlarm, unlockAudioOnFirstInteraction } from './sounds'

/** not_open = no start time set yet: voting stays closed until an admin opens it */
export type VotingPhase = 'not_open' | 'upcoming' | 'open' | 'closed'

interface ScheduleState {
    startsAt: number | null
    endsAt: number | null
    /** server clock minus this device's clock, in ms */
    clockOffset: number
}

interface ScheduleContextValue extends ScheduleState {
    isLoading: boolean
    reload: () => Promise<void>
}

const FINAL_MINUTE_MS = 60_000
const emptySchedule: ScheduleState = { startsAt: null, endsAt: null, clockOffset: 0 }
const ScheduleContext = createContext<ScheduleContextValue | null>(null)

async function loadSchedule(): Promise<ScheduleState> {
    const requestedAt = Date.now()
    const { data, error } = await supabase.rpc('get_voting_schedule')
    if (error) throw error
    const latency = (Date.now() - requestedAt) / 2
    const row = (data ?? {}) as { starts_at?: string | null; ends_at?: string | null; server_now?: string }
    return {
        startsAt: row.starts_at ? Date.parse(row.starts_at) : null,
        endsAt: row.ends_at ? Date.parse(row.ends_at) : null,
        clockOffset: row.server_now ? Date.parse(row.server_now) + latency - Date.now() : 0,
    }
}

export function getPhase(s: Pick<ScheduleState, 'startsAt' | 'endsAt'>, now: number): VotingPhase {
    if (s.startsAt === null) return 'not_open'
    if (now < s.startsAt) return 'upcoming'
    if (s.endsAt !== null && now >= s.endsAt) return 'closed'
    return 'open'
}

/** Current time on the database clock, re-rendering every `intervalMs`. */
export function useServerNow(intervalMs = 250) {
    const { clockOffset } = useVotingSchedule()
    const [now, setNow] = useState(() => Date.now() + clockOffset)
    useEffect(() => {
        setNow(Date.now() + clockOffset)
        const id = setInterval(() => setNow(Date.now() + clockOffset), intervalMs)
        return () => clearInterval(id)
    }, [clockOffset, intervalMs])
    return now
}

export function useVotingSchedule() {
    const ctx = useContext(ScheduleContext)
    if (!ctx) throw new Error('useVotingSchedule must be used inside <VotingScheduleProvider>')
    return ctx
}

export function useVotingPhase() {
    const schedule = useVotingSchedule()
    const now = useServerNow()
    const phase = getPhase(schedule, now)
    const target = phase === 'upcoming' ? schedule.startsAt : phase === 'open' ? schedule.endsAt : null
    const remainingMs = target === null ? null : Math.max(0, target - now)
    return {
        ...schedule,
        now,
        phase,
        remainingMs,
        isFinalMinute: phase === 'open' && remainingMs !== null && remainingMs <= FINAL_MINUTE_MS,
        canVote: phase === 'open',
    }
}

/** 3725000 -> "01:02:05" (hours keep counting past 24; no date is shown) */
export function formatCountdown(ms: number) {
    const total = Math.ceil(ms / 1000)
    const h = Math.floor(total / 3600)
    const m = Math.floor((total % 3600) / 60)
    const s = total % 60
    return [h, m, s].map(n => String(n).padStart(2, '0')).join(':')
}

/** Plays the start / last-minute / end alarms when those moments happen while the page is open. */
function AlarmWatcher() {
    const { phase, isFinalMinute, isLoading } = useVotingPhase()
    const previous = useRef<{ phase: VotingPhase; finalMinute: boolean } | null>(null)

    useEffect(() => {
        if (isLoading) return
        const before = previous.current
        previous.current = { phase, finalMinute: isFinalMinute }
        if (!before) return
        if (phase === 'open' && before.phase !== 'open') playStartAlarm()
        else if (phase === 'open' && isFinalMinute && !before.finalMinute) playFinalMinuteAlarm()
        else if (phase === 'closed' && before.phase === 'open') playEndAlarm()
    }, [phase, isFinalMinute, isLoading])

    return null
}

export function VotingScheduleProvider({ children }: { children: ReactNode }) {
    const { data, isLoading, reload } = useRealtimeData(loadSchedule, ['voting_schedule'], emptySchedule)

    useEffect(() => unlockAudioOnFirstInteraction(), [])

    return (
        <ScheduleContext.Provider value={{ ...data, isLoading, reload }}>
            <AlarmWatcher />
            {children}
        </ScheduleContext.Provider>
    )
}
