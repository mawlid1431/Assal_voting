import { motion } from 'framer-motion';
import { leadershipAPI } from '../src/lib/api';
import type { Leadership as LeadershipType } from '../src/lib/supabase';
import { useRealtimeData } from '../src/lib/useRealtimeData';
import { PersonPhoto } from './PersonPhoto';

export function Leadership() {
  const { data: leaders, isLoading } = useRealtimeData<LeadershipType[]>(leadershipAPI.getAll, ['leadership'], []);

  if (isLoading) {
    return (
      <section className="py-20 px-4 bg-gradient-to-br from-green-50 to-white">
        <div className="max-w-6xl mx-auto text-center">
          <p className="text-xl">Loading leadership...</p>
        </div>
      </section>
    );
  }

  return (
    <section className="py-20 px-4 bg-gradient-to-br from-green-50 to-white">
      <div className="max-w-6xl mx-auto">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6 }}
          className="text-center mb-16"
        >
          <h2 className="text-4xl md:text-5xl mb-4 text-black">Leadership & Top Management</h2>
          <p className="text-lg text-gray-700">
            Meet the dedicated individuals leading our community forward
          </p>
        </motion.div>

        {leaders.length === 0 && (
          <p className="text-center text-gray-600">Our leadership team will be listed here soon.</p>
        )}

        <div className="flex flex-wrap justify-center gap-6 *:w-[calc(50%-0.75rem)] md:*:w-[calc(33.333%-1rem)] lg:*:w-[calc(25%-1.125rem)]">
          {leaders.map((leader, index) => (
            <motion.div
              key={leader.id}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6, delay: index * 0.1 }}
              className="bg-white rounded-xl overflow-hidden shadow-lg hover:shadow-2xl transition-all duration-300 hover:scale-105 border-t-4 border-green-600"
            >
              <div className="aspect-square overflow-hidden bg-gray-200">
                <PersonPhoto name={leader.name} src={leader.image_url} className="w-full h-full" initialsClassName="text-5xl" />
              </div>
              <div className="p-4 text-center">
                <h3 className="text-lg font-bold mb-1 text-black">{leader.name}</h3>
                <p className="text-sm text-green-600">{leader.role}</p>
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}