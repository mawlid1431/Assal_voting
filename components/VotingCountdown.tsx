import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlarmClock, Lock, Timer } from 'lucide-react';
import { formatCountdown, useVotingPhase } from '../src/lib/votingSchedule';

function useScrolledPastHero() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > window.innerHeight * 0.6);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return scrolled;
}

function Digits({ ms, className }: { ms: number; className: string }) {
  const text = formatCountdown(ms);
  return (
    <span className={`font-mono tabular-nums font-bold tracking-wider ${className}`} aria-live="off">
      {text}
    </span>
  );
}

/** Large countdown shown in the hero section. */
export function VotingCountdown() {
  const { phase, remainingMs, isFinalMinute, isLoading } = useVotingPhase();
  if (isLoading) return null;

  if (phase === 'closed' || phase === 'not_open') {
    return (
      <div className={`inline-flex items-center gap-3 rounded-2xl px-6 py-4 shadow-xl ${phase === 'closed' ? 'bg-gray-900 text-white' : 'bg-white text-gray-800 border-2 border-gray-200'}`}>
        <Lock className="w-6 h-6" />
        <span className="text-lg sm:text-xl font-semibold">{phase === 'closed' ? 'Voting has ended' : 'Voting is not open yet'}</span>
      </div>
    );
  }

  const label = phase === 'upcoming' ? 'Voting opens in' : isFinalMinute ? 'Last minute! Voting closes in' : 'Voting closes in';
  const seconds = Math.ceil((remainingMs ?? 0) / 1000);

  return (
    <motion.div
      role="timer"
      aria-label={`${label} ${formatCountdown(remainingMs ?? 0)}`}
      className={`inline-flex flex-col items-center rounded-2xl px-6 sm:px-10 py-4 sm:py-5 shadow-xl border-2 transition-colors duration-500 ${isFinalMinute
        ? 'bg-red-600 border-red-700 text-white'
        : phase === 'upcoming'
          ? 'bg-white border-gray-200 text-gray-900'
          : 'bg-green-600 border-green-700 text-white'
        }`}
      animate={isFinalMinute ? { scale: [1, 1.04, 1] } : { scale: 1 }}
      transition={isFinalMinute ? { duration: 1, repeat: Infinity } : undefined}
    >
      <span className="flex items-center gap-2 text-sm sm:text-base font-semibold uppercase tracking-wide opacity-90">
        {isFinalMinute ? <AlarmClock className="w-5 h-5" /> : <Timer className="w-5 h-5" />}
        {label}
      </span>
      <motion.span
        key={isFinalMinute ? seconds : 'steady'}
        initial={isFinalMinute ? { opacity: 0.4, y: -4 } : false}
        animate={{ opacity: 1, y: 0 }}
      >
        <Digits ms={remainingMs ?? 0} className="text-4xl sm:text-6xl" />
      </motion.span>
    </motion.div>
  );
}

/** Small countdown that follows the visitor once they scroll past the hero. */
export function FloatingVotingCountdown() {
  const { phase, remainingMs, isFinalMinute, isLoading } = useVotingPhase();
  const scrolled = useScrolledPastHero();
  const visible = scrolled && !isLoading && (phase === 'upcoming' || phase === 'open');

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          role="timer"
          className={`fixed top-4 left-1/2 z-40 -translate-x-1/2 flex items-center gap-2 rounded-full px-4 py-2 shadow-lg border-2 ${isFinalMinute
            ? 'bg-red-600 border-red-700 text-white'
            : phase === 'upcoming'
              ? 'bg-white border-gray-200 text-gray-900'
              : 'bg-green-600 border-green-700 text-white'
            }`}
          initial={{ opacity: 0, y: -20 }}
          animate={isFinalMinute ? { opacity: 1, y: 0, scale: [1, 1.06, 1] } : { opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -20 }}
          transition={isFinalMinute ? { scale: { duration: 1, repeat: Infinity } } : undefined}
        >
          {isFinalMinute ? <AlarmClock className="w-4 h-4" /> : <Timer className="w-4 h-4" />}
          <span className="text-xs sm:text-sm font-semibold">{phase === 'upcoming' ? 'Opens in' : 'Closes in'}</span>
          <Digits ms={remainingMs ?? 0} className="text-base sm:text-lg" />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
