import { motion } from 'framer-motion';
import { Vote } from 'lucide-react';
import { useState } from 'react';
import { SimpleVotingModal } from './SimpleVotingModal';
import { votingPositionsAPI } from '../src/lib/api';
import type { VotingPosition } from '../src/lib/supabase';
import { POSITIONS, getCandidateSlot, getPosition, groupBySlot } from '../src/lib/positions';
import { useRealtimeData } from '../src/lib/useRealtimeData';
import { useVotingPhase } from '../src/lib/votingSchedule';
import { PersonPhoto } from './PersonPhoto';

export function VotingPositions() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const { data: positions, isLoading } = useRealtimeData<VotingPosition[]>(votingPositionsAPI.getAll, ['voting_positions'], []);
  const { phase, canVote } = useVotingPhase();

  if (isLoading) {
    return (
      <section className="py-20 px-4 bg-gradient-to-br from-green-50 to-red-50">
        <div className="max-w-6xl mx-auto text-center">
          <p className="text-xl">Loading voting positions...</p>
        </div>
      </section>
    );
  }

  const handleVoteClick = () => {
    setIsModalOpen(true);
  };

  const grouped = groupBySlot(positions);

  const renderCandidateCard = (candidate: VotingPosition, index: number) => {
    const { color, borderColor, label } = getPosition(getCandidateSlot(candidate));
    return (
      <motion.div
        key={candidate.id}
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        transition={{ duration: 0.6, delay: index * 0.1 }}
        className={`bg-white rounded-xl overflow-hidden shadow-lg hover:shadow-xl transition-all duration-300 border-2 ${borderColor}`}
      >
        <div className="aspect-[3/4] overflow-hidden bg-gray-200">
          <PersonPhoto name={candidate.name} src={candidate.image_url} className="w-full h-full" initialsClassName="text-5xl" />
        </div>

        <div className={`bg-gradient-to-r ${color} p-2 text-center`}>
          <p className="text-white text-sm">{label}</p>
        </div>

        <div className="p-3 text-center">
          <h3 className="text-base mb-3 text-black">{candidate.name}</h3>
          <motion.button
            whileHover={canVote ? { scale: 1.05 } : undefined}
            whileTap={canVote ? { scale: 0.95 } : undefined}
            onClick={handleVoteClick}
            disabled={!canVote}
            className="bg-black hover:bg-gray-800 text-white px-4 py-2 rounded-lg transition-colors duration-300 flex items-center gap-2 mx-auto text-sm disabled:bg-gray-400 disabled:cursor-not-allowed"
          >
            <Vote size={16} />
            {phase === 'open' ? 'Vote' : phase === 'closed' ? 'Closed' : phase === 'upcoming' ? 'Opens soon' : 'Not open yet'}
          </motion.button>
        </div>
      </motion.div>
    );
  };

  return (
    <section id="candidates" className="py-20 px-4 bg-gradient-to-br from-green-50 to-red-50">
      <div className="max-w-6xl mx-auto">
        {/* Main Header */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6 }}
          className="text-center mb-16"
        >
          <h2 className="text-4xl md:text-5xl mb-4 text-black">Voting Positions</h2>
          <p className="text-lg text-gray-700">
            Choose your leaders for the upcoming term
          </p>
        </motion.div>

        {positions.length === 0 && (
          <div className="text-center bg-white rounded-xl shadow p-10 border-2 border-dashed border-gray-300">
            <p className="text-xl text-gray-800 mb-2">Candidates will be announced soon</p>
            <p className="text-gray-600">The President and Vice President candidates will appear here once they are added.</p>
          </div>
        )}

        {POSITIONS.filter(({ slot }) => grouped[slot].length > 0).map(({ slot, label, color }) => (
          <motion.div
            key={slot}
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
            className="mb-12"
          >
            <h3 className={`text-3xl font-bold text-center mb-8 bg-gradient-to-r ${color} bg-clip-text text-transparent`}>
              {label}
            </h3>
            <div className="flex flex-wrap justify-center gap-6 *:w-[calc(50%-0.75rem)] md:*:w-[calc(33.333%-1rem)]">
              {grouped[slot].map((candidate, index) => renderCandidateCard(candidate, index))}
            </div>
          </motion.div>
        ))}
      </div>
      <SimpleVotingModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        positions={positions}
      />
    </section>
  );
}
