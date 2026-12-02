import { useRef, useState } from 'react';
import { AlarmClock, CalendarClock, Play, Plus, Square, Timer, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatCountdown, useVotingPhase } from '../lib/votingSchedule';

type Day = 0 | 1;
interface ClockTime { hour: number; minute: number; pm: boolean }

const DURATIONS = [
    { minutes: 15, label: '15 min' },
    { minutes: 30, label: '30 min' },
    { minutes: 60, label: '1 hour' },
    { minutes: 120, label: '2 hours' },
    { minutes: 180, label: '3 hours' },
    { minutes: 360, label: '6 hours' },
    { minutes: 0, label: 'No end time' },
];
const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);

function nextQuarterHour(offsetMinutes = 0): ClockTime {
    const d = new Date(Date.now() + offsetMinutes * 60_000);
    d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
    const h = d.getHours();
    return { hour: h % 12 || 12, minute: d.getMinutes() % 60, pm: h >= 12 };
}

function toTimestamp(day: Day, t: ClockTime) {
    const d = new Date();
    d.setDate(d.getDate() + day);
    d.setHours((t.hour % 12) + (t.pm ? 12 : 0), t.minute, 0, 0);
    return d.getTime();
}

const formatDateTime = (ms: number) =>
    new Date(ms).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function DayPicker({ value, onChange }: { value: Day; onChange: (d: Day) => void }) {
    return (
        <div className="grid grid-cols-2 gap-2">
            {(['Today', 'Tomorrow'] as const).map((label, i) => (
                <button
                    key={label}
                    type="button"
                    onClick={() => onChange(i as Day)}
                    className={`px-4 py-2 rounded-lg border-2 font-medium transition-colors ${value === i ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-700 border-gray-300 hover:border-gray-400'}`}
                >
                    {label}
                </button>
            ))}
        </div>
    );
}

function TimePicker({ value, onChange, label }: { value: ClockTime; onChange: (t: ClockTime) => void; label: string }) {
    const select = 'px-3 py-2 border-2 border-gray-300 rounded-lg bg-white focus:border-green-600 focus:outline-none';
    return (
        <div className="flex items-center gap-2" role="group" aria-label={label}>
            <select aria-label="Hour" className={select} value={value.hour} onChange={e => onChange({ ...value, hour: Number(e.target.value) })}>
                {HOURS.map(h => <option key={h} value={h}>{h}</option>)}
            </select>
            <span className="font-bold text-gray-500">:</span>
            <select aria-label="Minute" className={select} value={value.minute} onChange={e => onChange({ ...value, minute: Number(e.target.value) })}>
                {MINUTES.map(m => <option key={m} value={m}>{String(m).padStart(2, '0')}</option>)}
            </select>
            <div className="grid grid-cols-2 rounded-lg border-2 border-gray-300 overflow-hidden">
                {(['AM', 'PM'] as const).map(p => {
                    const active = (p === 'PM') === value.pm;
                    return (
                        <button
                            key={p}
                            type="button"
                            onClick={() => onChange({ ...value, pm: p === 'PM' })}
                            className={`px-3 py-2 text-sm font-semibold ${active ? 'bg-gray-900 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'}`}
                        >
                            {p}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

export function VotingScheduleManager() {
    const { phase, remainingMs, isFinalMinute, startsAt, endsAt, now, reload } = useVotingPhase();

    const [startDay, setStartDay] = useState<Day>(0);
    const [startTime, setStartTime] = useState<ClockTime>(() => nextQuarterHour(15));
    const [endMode, setEndMode] = useState<'duration' | 'clock'>('duration');
    const [duration, setDuration] = useState(60);
    const [endDay, setEndDay] = useState<Day>(0);
    const [endTime, setEndTime] = useState<ClockTime>(() => nextQuarterHour(75));
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [busy, setBusy] = useState(false);
    const lock = useRef(false);

    const endFor = (start: number): number | null => {
        if (endMode === 'clock') return toTimestamp(endDay, endTime);
        return duration === 0 ? null : start + duration * 60_000;
    };

    const save = async (starts: number | null, ends: number | null, successMessage: string) => {
        if (lock.current) return;
        if (starts !== null && ends !== null && ends <= starts) {
            setError('The end time must be after the start time.');
            return;
        }
        lock.current = true;
        setBusy(true);
        setError('');
        try {
            const { error: dbError } = await supabase
                .from('voting_schedule')
                .update({
                    starts_at: starts === null ? null : new Date(starts).toISOString(),
                    ends_at: ends === null ? null : new Date(ends).toISOString(),
                    updated_at: new Date().toISOString(),
                })
                .eq('id', true);
            if (dbError) throw dbError;
            await reload();
            setNotice(successMessage);
            setTimeout(() => setNotice(''), 4000);
        } catch (e: any) {
            setError(e.message?.includes('voting_schedule')
                ? 'The voting schedule table is missing. Run data/voting_rules.sql in the Supabase SQL Editor.'
                : `Could not save: ${e.message || 'unknown error'}`);
        } finally {
            lock.current = false;
            setBusy(false);
        }
    };

    const startNow = () => {
        const end = endFor(now);
        if (end !== null && end <= now) {
            setError('The end time has already passed. Choose a later end time.');
            return;
        }
        save(now, end, 'Voting has started.');
    };

    const scheduleStart = () => {
        const start = toTimestamp(startDay, startTime);
        if (start <= Date.now()) {
            setError('That start time has already passed. Choose a later time, or press "Start voting now".');
            return;
        }
        save(start, endFor(start), `Voting will start ${formatDateTime(start)}.`);
    };

    const endNow = () => {
        if (!confirm('End voting now? Nobody will be able to vote after this.')) return;
        save(Math.min(startsAt ?? now - 1000, now - 1000), now, 'Voting has ended.');
    };

    const extend = (minutes: number) => {
        if (endsAt === null) return;
        save(startsAt, endsAt + minutes * 60_000, `Added ${minutes} minutes.`);
    };

    const clear = () => {
        if (!confirm('Close voting and clear the times? Voters will see "Voting is not open yet" until you start it again.')) return;
        save(null, null, 'Voting is closed. Press "Start voting now" when you are ready.');
    };

    const statusStyles = isFinalMinute
        ? 'bg-red-600 text-white'
        : phase === 'open' ? 'bg-green-600 text-white'
            : phase === 'upcoming' ? 'bg-blue-600 text-white'
                : phase === 'closed' ? 'bg-gray-900 text-white' : 'bg-gray-700 text-white';
    const statusLabel = {
        not_open: 'Voting is closed. Add your candidates, then press "Start voting now"',
        upcoming: 'Voting opens in',
        open: isFinalMinute ? 'Last minute! Voting closes in' : 'Voting is open, closes in',
        closed: 'Voting has ended',
    }[phase];

    const card = 'bg-white rounded-xl shadow-lg p-4 sm:p-6';
    const previewStart = toTimestamp(startDay, startTime);

    return (
        <div className="space-y-6">
            {/* Current status */}
            <div className={`rounded-xl shadow-lg p-5 sm:p-6 transition-colors duration-500 ${statusStyles} ${isFinalMinute ? 'animate-pulse' : ''}`}>
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div>
                        <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide opacity-90">
                            {isFinalMinute ? <AlarmClock size={18} /> : <Timer size={18} />}
                            {statusLabel}
                        </p>
                        {remainingMs !== null && (
                            <p className="font-mono tabular-nums text-5xl sm:text-6xl font-bold mt-1">{formatCountdown(remainingMs)}</p>
                        )}
                    </div>
                    <div className="text-sm space-y-1 opacity-90">
                        <p><span className="font-semibold">Start:</span> {startsAt ? formatDateTime(startsAt) : 'not set'}</p>
                        <p><span className="font-semibold">End:</span> {endsAt ? formatDateTime(endsAt) : 'not set'}</p>
                    </div>
                </div>

                {(phase === 'open' || phase === 'upcoming') && (
                    <div className="flex flex-wrap gap-2 mt-5">
                        {phase === 'open' && endsAt !== null && [5, 15, 30].map(m => (
                            <button
                                key={m}
                                type="button"
                                disabled={busy}
                                onClick={() => extend(m)}
                                className="flex items-center gap-1 px-3 py-2 rounded-lg bg-white/20 hover:bg-white/30 text-sm font-semibold disabled:opacity-50"
                            >
                                <Plus size={16} /> {m} min
                            </button>
                        ))}
                        {phase === 'open' && (
                            <button
                                type="button"
                                disabled={busy}
                                onClick={endNow}
                                className="flex items-center gap-1 px-3 py-2 rounded-lg bg-white text-red-700 hover:bg-red-50 text-sm font-semibold disabled:opacity-50"
                            >
                                <Square size={16} /> End voting now
                            </button>
                        )}
                    </div>
                )}
            </div>

            <div className="grid lg:grid-cols-2 gap-6">
                {/* End */}
                <div className={card}>
                    <h3 className="text-lg font-bold text-gray-800 mb-1">1. How long voting lasts</h3>
                    <p className="text-sm text-gray-500 mb-4">Pick a length, or choose an exact end time.</p>
                    <div className="grid grid-cols-2 gap-2 mb-4">
                        {(['duration', 'clock'] as const).map(mode => (
                            <button
                                key={mode}
                                type="button"
                                onClick={() => setEndMode(mode)}
                                className={`px-4 py-2 rounded-lg border-2 font-medium transition-colors ${endMode === mode ? 'bg-green-600 text-white border-green-600' : 'bg-white text-gray-700 border-gray-300 hover:border-gray-400'}`}
                            >
                                {mode === 'duration' ? 'Length' : 'End at a time'}
                            </button>
                        ))}
                    </div>
                    {endMode === 'duration' ? (
                        <div className="grid grid-cols-3 gap-2">
                            {DURATIONS.map(d => (
                                <button
                                    key={d.minutes}
                                    type="button"
                                    onClick={() => setDuration(d.minutes)}
                                    className={`px-3 py-2 rounded-lg border-2 font-medium transition-colors ${d.minutes === 0 ? 'col-span-3' : ''} ${duration === d.minutes ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-700 border-gray-300 hover:border-gray-400'}`}
                                >
                                    {d.label}
                                </button>
                            ))}
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <DayPicker value={endDay} onChange={setEndDay} />
                            <TimePicker label="End time" value={endTime} onChange={setEndTime} />
                        </div>
                    )}
                </div>

                {/* Start */}
                <div className={card}>
                    <h3 className="text-lg font-bold text-gray-800 mb-1">2. Start voting</h3>
                    <p className="text-sm text-gray-500 mb-4">Start right now with an alarm, or schedule a start time.</p>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={startNow}
                        className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-green-600 to-green-700 hover:from-green-700 hover:to-green-800 text-white px-6 py-4 rounded-lg text-lg font-semibold shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        <Play size={22} />
                        {busy ? 'Saving...' : 'Start voting now'}
                    </button>
                    <p className="text-xs text-gray-500 mt-2 text-center">
                        {endMode === 'clock'
                            ? `Ends ${formatDateTime(toTimestamp(endDay, endTime))}`
                            : duration === 0
                                ? 'Stays open until you press "End voting now"'
                                : `Ends ${DURATIONS.find(d => d.minutes === duration)?.label} after starting`}
                    </p>

                    <div className="my-5 flex items-center gap-3 text-xs uppercase tracking-wide text-gray-400">
                        <span className="h-px flex-1 bg-gray-200" /> or schedule <span className="h-px flex-1 bg-gray-200" />
                    </div>

                    <div className="space-y-3">
                        <DayPicker value={startDay} onChange={setStartDay} />
                        <TimePicker label="Start time" value={startTime} onChange={setStartTime} />
                        <button
                            type="button"
                            disabled={busy}
                            onClick={scheduleStart}
                            className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-lg font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            <CalendarClock size={20} />
                            {busy ? 'Saving...' : 'Schedule start'}
                        </button>
                        <p className="text-xs text-gray-500 text-center">
                            {formatDateTime(previewStart)} until {(() => { const end = endFor(previewStart); return end === null ? 'you end it' : formatDateTime(end); })()}
                        </p>
                    </div>
                </div>
            </div>

            {error && <div role="alert" className="rounded-lg border-2 border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}
            {notice && <div role="status" className="rounded-lg border-2 border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{notice}</div>}

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-sm text-gray-600">
                <p>Voting stays closed until you start it. Voters only see the countdown (hours, minutes, seconds), not the date. An alarm plays when voting starts and when the last minute begins.</p>
                {phase !== 'not_open' && (
                    <button
                        type="button"
                        disabled={busy}
                        onClick={clear}
                        className="shrink-0 flex items-center gap-1 text-red-600 hover:underline disabled:opacity-50"
                    >
                        <Trash2 size={16} /> Reset (close voting)
                    </button>
                )}
            </div>
        </div>
    );
}
