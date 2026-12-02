import type { VotingPosition } from './supabase'

export type PositionSlot = 'president' | 'vice_president'

export const POSITIONS: Array<{ slot: PositionSlot; label: string; color: string; borderColor: string }> = [
    { slot: 'president', label: 'President', color: 'from-red-600 to-red-700', borderColor: 'border-red-600' },
    { slot: 'vice_president', label: 'Vice President', color: 'from-green-600 to-green-700', borderColor: 'border-green-600' },
]

export const getPosition = (slot: string) => POSITIONS.find(p => p.slot === slot) ?? POSITIONS[0]

export const getPositionLabel = (slot: string) => POSITIONS.find(p => p.slot === slot)?.label ?? slot

export function getCandidateSlot(candidate: Pick<VotingPosition, 'role' | 'position_slot'>): PositionSlot {
    if (candidate.position_slot) return candidate.position_slot
    return candidate.role.toLowerCase().includes('vice') ? 'vice_president' : 'president'
}

export function groupBySlot<T extends Pick<VotingPosition, 'role' | 'position_slot'>>(candidates: T[]) {
    const groups: Record<PositionSlot, T[]> = { president: [], vice_president: [] }
    candidates.forEach(c => groups[getCandidateSlot(c)]?.push(c))
    return groups
}
