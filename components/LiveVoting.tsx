import { motion, useSpring, useTransform, AnimatePresence } from 'framer-motion';
import { TrendingUp, Trophy, Users } from 'lucide-react';
import { useState, useEffect, useRef, useCallback } from 'react';
import { votingPositionsAPI, rankingsAPI } from '../src/lib/api';
import { supabase } from '../src/lib/supabase';
import type { VotingPosition } from '../src/lib/supabase';
import { POSITIONS, groupBySlot, type PositionSlot } from '../src/lib/positions';

interface CandidateResult {
  candidate: VotingPosition;
  votes: number;
  percentage: number;
  rank: number;
}

interface RaceResult {
  totalVotes: number;
  results: CandidateResult[];
}

const FALLBACK_REFRESH_MS = 30000;

// Largest-remainder rounding so the whole-number percentages in a race always add up to 100
function toPercentages(votes: number[]): number[] {
  const total = votes.reduce((a, b) => a + b, 0);
  if (total === 0) return votes.map(() => 0);
  const exact = votes.map(v => (v / total) * 100);
  const floored = exact.map(Math.floor);
  let remaining = 100 - floored.reduce((a, b) => a + b, 0);
  exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder)
    .forEach(({ index }) => {
      if (remaining > 0) {
        floored[index] += 1;
        remaining -= 1;
      }
    });
  return floored;
}

function AnimatedNumber({ value, suffix = '' }: { value: number; suffix?: string }) {
  const spring = useSpring(value, { stiffness: 90, damping: 20 });
  const display = useTransform(spring, latest => `${Math.round(latest)}${suffix}`);

  useEffect(() => {
    spring.set(value);
  }, [spring, value]);

  return <motion.span>{display}</motion.span>;
}

export function LiveVoting() {
  const [races, setRaces] = useState<Partial<Record<PositionSlot, RaceResult>>>({});
  const [totalVoters, setTotalVoters] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isLive, setIsLive] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const reloadTimer = useRef<ReturnType<typeof setTimeout>>();

  const loadVotingData = useCallback(async () => {
    try {
      const [candidates, tallies] = await Promise.all([
        votingPositionsAPI.getAll(),
        rankingsAPI.getVoteTallies(),
      ]);

      const votesByCandidate = new Map<string, number>();
      tallies.forEach(t => votesByCandidate.set(t.candidate_id, (votesByCandidate.get(t.candidate_id) || 0) + 1));

      const grouped = groupBySlot(candidates);
      const nextRaces: Partial<Record<PositionSlot, RaceResult>> = {};

      POSITIONS.forEach(({ slot }) => {
        const sorted = [...grouped[slot]]
          .map(candidate => ({ candidate, votes: votesByCandidate.get(candidate.id) || 0 }))
          .sort((a, b) => b.votes - a.votes || a.candidate.name.localeCompare(b.candidate.name));
        if (sorted.length === 0) return;

        const percentages = toPercentages(sorted.map(s => s.votes));
        nextRaces[slot] = {
          totalVotes: sorted.reduce((sum, s) => sum + s.votes, 0),
          results: sorted.map((s, i) => ({
            ...s,
            percentage: percentages[i],
            // Equal votes share the same rank
            rank: sorted.findIndex(other => other.votes === s.votes) + 1,
          })),
        };
      });

      setRaces(nextRaces);
      setTotalVoters(new Set(tallies.map(t => t.voter_id)).size);
      setLastUpdated(new Date());
    } catch (error) {
      console.error('Error loading voting data:', error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadVotingData();

    // Several votes can land at once; batch them into a single reload
    const scheduleReload = () => {
      clearTimeout(reloadTimer.current);
      reloadTimer.current = setTimeout(loadVotingData, 300);
    };

    const channel = supabase
      .channel('live-voting-results')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'candidate_rankings' }, scheduleReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'voting_positions' }, scheduleReload)
      .subscribe(status => setIsLive(status === 'SUBSCRIBED'));

    const fallback = setInterval(loadVotingData, FALLBACK_REFRESH_MS);

    return () => {
      clearTimeout(reloadTimer.current);
      clearInterval(fallback);
      supabase.removeChannel(channel);
    };
  }, [loadVotingData]);

  if (isLoading) {
    return (
      <section id="live-voting" className="py-20 px-4 bg-gradient-to-br from-green-50 via-white to-red-50">
        <div className="max-w-7xl mx-auto text-center">
          <p className="text-xl text-gray-600">Loading live results...</p>
        </div>
      </section>
    );
  }

  const renderRace = (slot: PositionSlot, label: string, color: string, race: RaceResult) => (
    <motion.div
      key={slot}
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.5 }}
      className="bg-white rounded-2xl shadow-lg border border-gray-200 overflow-hidden"
    >
      <div className={`bg-gradient-to-r ${color} px-6 py-4 flex items-center justify-between text-white`}>
        <h3 className="text-xl md:text-2xl font-bold">{label}</h3>
        <span className="text-sm bg-white/20 rounded-full px-3 py-1">
          <AnimatedNumber value={race.totalVotes} /> {race.totalVotes === 1 ? 'vote' : 'votes'}
        </span>
      </div>

      <div className="p-4 md:p-6 space-y-3">
        <AnimatePresence initial={false} mode="popLayout">
          {race.results.map(({ candidate, votes, percentage, rank }) => {
            const isLeader = rank === 1 && votes > 0;
            const isTied = isLeader && race.results.filter(r => r.rank === 1).length > 1;

            return (
              <motion.div
                key={candidate.id}
                layout
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ layout: { type: 'spring', stiffness: 260, damping: 30 }, duration: 0.3 }}
                className={`relative rounded-xl border-2 p-3 md:p-4 ${isLeader ? 'border-yellow-400 bg-yellow-50/60' : 'border-gray-100 bg-gray-50'}`}
              >
                <div className="flex items-center gap-3 md:gap-4">
                  <div className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-sm font-bold ${isLeader ? 'bg-yellow-400 text-black' : 'bg-gray-200 text-gray-600'}`}>
                    {isLeader ? <Trophy size={16} /> : rank}
                  </div>

                  <img
                    src={candidate.image_url || 'https://via.placeholder.com/100'}
                    alt={candidate.name}
                    className="w-12 h-12 md:w-14 md:h-14 shrink-0 rounded-full object-cover border-2 border-white shadow"
                  />

                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline justify-between gap-2 mb-2">
                      <p className="font-semibold text-black truncate">
                        {candidate.name}
                        {isLeader && (
                          <span className="ml-2 text-xs font-medium text-yellow-700 bg-yellow-200 rounded-full px-2 py-0.5 align-middle">
                            {isTied ? 'Tied for lead' : 'Leading'}
                          </span>
                        )}
                      </p>
                      <p className={`text-2xl md:text-3xl font-bold tabular-nums bg-gradient-to-r ${color} bg-clip-text text-transparent`}>
                        <AnimatedNumber value={percentage} suffix="%" />
                      </p>
                    </div>

                    <div className="h-4 bg-gray-200 rounded-full overflow-hidden">
                      <motion.div
                        className={`h-full rounded-full bg-gradient-to-r ${color} relative overflow-hidden`}
                        initial={false}
                        animate={{ width: `${percentage}%` }}
                        transition={{ type: 'spring', stiffness: 60, damping: 18 }}
                      >
                        <motion.div
                          className="absolute inset-0 bg-gradient-to-r from-transparent via-white/40 to-transparent"
                          animate={{ x: ['-100%', '100%'] }}
                          transition={{ repeat: Infinity, duration: 2.2, ease: 'linear' }}
                        />
                      </motion.div>
                    </div>

                    <p className="mt-1 text-xs text-gray-600 tabular-nums">
                      <AnimatedNumber value={votes} /> of {race.totalVotes} {race.totalVotes === 1 ? 'vote' : 'votes'}
                    </p>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </motion.div>
  );

  const activeRaces = POSITIONS.filter(p => races[p.slot]);

  return (
    <section id="live-voting" className="py-20 px-4 bg-gradient-to-br from-green-50 via-white to-red-50">
      <div className="max-w-5xl mx-auto">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6 }}
          className="text-center mb-12"
        >
          <div className="flex justify-center mb-4">
            <div className="bg-gradient-to-r from-red-600 to-green-600 p-3 rounded-full">
              <TrendingUp className="w-10 h-10 text-white" />
            </div>
          </div>
          <h2 className="text-4xl md:text-5xl leading-normal pb-1 mb-3 bg-gradient-to-r from-red-600 via-black to-green-600 bg-clip-text text-transparent">
            Live Voting Results
          </h2>
          <p className="text-lg text-gray-700 flex items-center justify-center gap-2">
            <Users size={20} />
            <AnimatedNumber value={totalVoters} /> {totalVoters === 1 ? 'voter has' : 'voters have'} voted
          </p>
        </motion.div>

        {activeRaces.length === 0 ? (
          <p className="text-center text-gray-600">No candidates have been added yet.</p>
        ) : (
          <div className="space-y-8">
            {activeRaces.map(({ slot, label, color }) => renderRace(slot, label, color, races[slot]!))}
          </div>
        )}

        <div className="text-center mt-10">
          <div className="inline-flex items-center gap-2 bg-white border-2 border-green-600 rounded-lg px-5 py-2 shadow-md text-sm text-gray-700">
            <span className="relative flex h-3 w-3">
              {isLive && <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>}
              <span className={`relative inline-flex rounded-full h-3 w-3 ${isLive ? 'bg-green-500' : 'bg-yellow-500'}`}></span>
            </span>
            {isLive ? 'Live: results update instantly when someone votes' : 'Updating every 30 seconds'}
            {lastUpdated && <span className="text-gray-500">• last update {lastUpdated.toLocaleTimeString()}</span>}
          </div>
        </div>
      </div>
    </section>
  );
}
