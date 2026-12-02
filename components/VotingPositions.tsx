import { motion } from 'framer-motion';
import { Vote } from 'lucide-react';
import { useState, useEffect } from 'react';
import { SimpleVotingModal } from './SimpleVotingModal';
import { votingPositionsAPI } from '../src/lib/api';
import type { VotingPosition } from '../src/lib/supabase';
import { POSITIONS, getCandidateSlot, getPosition, groupBySlot } from '../src/lib/positions';

export function VotingPositions() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [positions, setPositions] = useState<VotingPosition[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    loadPositions();
  }, []);

  const loadPositions = async () => {
    try {
      const data = await votingPositionsAPI.getAll();
      setPositions(data);
    } catch (error) {
      console.error('Error loading voting positions:', error);
    } finally {
      setIsLoading(false);
    }
  };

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
          <img
            src={candidate.image_url || 'https://via.placeholder.com/400'}
            alt={candidate.name}
            className="w-full h-full object-cover"
          />
        </div>

        <div className={`bg-gradient-to-r ${color} p-2 text-center`}>
          <p className="text-white text-sm">{label}</p>
        </div>

        <div className="p-3 text-center">
          <h3 className="text-base mb-3 text-black">{candidate.name}</h3>
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={handleVoteClick}
            className="bg-black hover:bg-gray-800 text-white px-4 py-2 rounded-lg transition-colors duration-300 flex items-center gap-2 mx-auto text-sm"
          >
            <Vote size={16} />
            Vote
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
            <div className="grid grid-cols-2 md:grid-cols-3 gap-6">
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
