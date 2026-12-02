import { supabase } from './supabase'
import type { VotingPosition, Leadership } from './supabase'
import type { PositionSlot } from './positions'

// Voting Positions API
export const votingPositionsAPI = {
    async getAll() {
        const { data, error } = await supabase
            .from('voting_positions')
            .select('*')
            .order('created_at', { ascending: false })

        if (error) throw error
        return data as VotingPosition[]
    },

    async create(position: Omit<VotingPosition, 'id' | 'created_at' | 'updated_at'>) {
        const { data, error } = await supabase
            .from('voting_positions')
            .insert([position])
            .select()

        if (error) throw error
        return data[0] as VotingPosition
    },

    async update(id: string, position: Partial<VotingPosition>) {
        const { data, error } = await supabase
            .from('voting_positions')
            .update({ ...position, updated_at: new Date().toISOString() })
            .eq('id', id)
            .select()

        if (error) throw error
        return data[0] as VotingPosition
    },

    async delete(id: string) {
        const { error } = await supabase
            .from('voting_positions')
            .delete()
            .eq('id', id)

        if (error) throw error
    },

    // Admin only: private contact details used to stop candidates voting in their own race
    async getContacts() {
        const { data, error } = await supabase
            .from('candidate_contacts')
            .select('candidate_id, email, phone_number')

        if (error) throw error
        return data as CandidateContact[]
    },

    async saveContact(contact: CandidateContact) {
        const { error } = await supabase
            .from('candidate_contacts')
            .upsert({
                candidate_id: contact.candidate_id,
                email: contact.email?.trim() || null,
                phone_number: contact.phone_number?.trim() || null,
                updated_at: new Date().toISOString()
            })

        if (error) throw error
    }
}

export interface CandidateContact {
    candidate_id: string
    email: string | null
    phone_number: string | null
}

// Leadership API
export const leadershipAPI = {
    async getAll() {
        const { data, error } = await supabase
            .from('leadership')
            .select('*')
            .order('created_at', { ascending: false })

        if (error) throw error
        return data as Leadership[]
    },

    async create(leader: Omit<Leadership, 'id' | 'created_at' | 'updated_at'>) {
        const { data, error } = await supabase
            .from('leadership')
            .insert([leader])
            .select()

        if (error) throw error
        return data[0] as Leadership
    },

    async update(id: string, leader: Partial<Leadership>) {
        const { data, error } = await supabase
            .from('leadership')
            .update({ ...leader, updated_at: new Date().toISOString() })
            .eq('id', id)
            .select()

        if (error) throw error
        return data[0] as Leadership
    },

    async delete(id: string) {
        const { error } = await supabase
            .from('leadership')
            .delete()
            .eq('id', id)

        if (error) throw error
    }
}

// Voting API - every rule (duplicates, candidate restrictions, valid picks)
// is enforced inside the database functions in data/voting_rules.sql
export type VoteErrorCode =
    | 'INVALID_NAME'
    | 'INVALID_EMAIL'
    | 'INVALID_PHONE'
    | 'ALREADY_VOTED'
    | 'CANDIDATE_NO_POSITIONS'
    | 'CANDIDATE_OWN_POSITION'
    | 'INVALID_VOTE'
    | 'NO_VOTES'
    | 'VOTING_NOT_OPEN'
    | 'VOTING_CLOSED'

export interface VoteCheckResult {
    ok: boolean
    code?: VoteErrorCode
    fields?: Array<'full_name' | 'email' | 'phone_number'>
    voted_at?: string | null
    blocked_positions?: PositionSlot[]
    candidate_name?: string | null
    position?: PositionSlot
    voter_id?: string
}

export interface VoterDetails {
    fullName: string
    email: string
    phoneNumber: string
}

export const votingAPI = {
    async checkEligibility(voter: VoterDetails) {
        const { data, error } = await supabase.rpc('check_voter_eligibility', {
            p_full_name: voter.fullName,
            p_email: voter.email,
            p_phone: voter.phoneNumber,
        })
        if (error) throw error
        return data as VoteCheckResult
    },

    async submitVote(voter: VoterDetails, votes: Partial<Record<PositionSlot, string>>) {
        const { data, error } = await supabase.rpc('submit_vote', {
            p_full_name: voter.fullName,
            p_email: voter.email,
            p_phone: voter.phoneNumber,
            p_votes: votes,
        })
        if (error) throw error
        return data as VoteCheckResult
    },
}

// Vote Attempts API (admin only - read access requires login)
export const voteAttemptsAPI = {
    async getAttemptsByEmail(email: string) {
        const { data, error } = await supabase
            .from('vote_attempts')
            .select('*')
            .eq('email', email)
            .order('created_at', { ascending: false })

        if (error) throw error
        return data
    },

    async getAttemptsByPhone(phoneNumber: string) {
        const { data, error } = await supabase
            .from('vote_attempts')
            .select('*')
            .eq('phone_number', phoneNumber)
            .order('created_at', { ascending: false })

        if (error) throw error
        return data
    },

    async getAllAttempts(limit: number = 100) {
        const { data, error } = await supabase
            .from('vote_attempts')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(limit)

        if (error) throw error
        return data
    },

    async getAttemptStats() {
        const { data, error } = await supabase
            .from('vote_attempts')
            .select('attempt_status')

        if (error) throw error

        return {
            total: data.length,
            successful: data.filter(a => a.attempt_status === 'success').length,
            rejected: data.filter(a => a.attempt_status.startsWith('rejected')).length,
            rejectedAlreadyVoted: data.filter(a => a.attempt_status === 'rejected_already_voted').length,
            rejectedCandidateOwnPosition: data.filter(a => a.attempt_status === 'rejected_candidate_own_position').length,
            rejectedInvalid: data.filter(a => a.attempt_status === 'rejected_invalid').length
        }
    }
}

// Candidate Rankings API
export const rankingsAPI = {
    // Public: only candidate/position per vote, no voter personal data
    async getVoteTallies() {
        const { data, error } = await supabase
            .from('candidate_rankings')
            .select('voter_id, candidate_id, position_slot')

        if (error) throw error
        return data as Array<{ voter_id: string; candidate_id: string; position_slot: string }>
    },

    async getVoterRankings(voterId: string) {
        const { data, error } = await supabase
            .from('candidate_rankings')
            .select(`
                *,
                candidate:voting_positions(*)
            `)
            .eq('voter_id', voterId)
            .order('position_slot')
            .order('rank_order')

        if (error) throw error
        return data
    },

    async getAllRankings() {
        const { data, error } = await supabase
            .from('candidate_rankings')
            .select(`
                *,
                voter:voters(*),
                candidate:voting_positions(*)
            `)
            .order('created_at', { ascending: false })

        if (error) throw error
        return data
    },

    async getCandidateStats(candidateId: string) {
        const { data, error } = await supabase
            .from('candidate_rankings')
            .select('rating, position_slot')
            .eq('candidate_id', candidateId)

        if (error) throw error

        if (!data || data.length === 0) {
            return {
                averageRating: 0,
                totalVotes: 0,
                positionBreakdown: {}
            }
        }

        const totalVotes = data.length
        const averageRating = data.reduce((sum, r) => sum + Number(r.rating), 0) / totalVotes
        const positionBreakdown = data.reduce((acc, r) => {
            acc[r.position_slot] = (acc[r.position_slot] || 0) + 1
            return acc
        }, {} as Record<string, number>)

        return {
            averageRating: Math.round(averageRating * 10) / 10,
            totalVotes,
            positionBreakdown
        }
    }
}

// Image Upload
export const uploadImage = async (file: File, bucket: string = 'candidate-images') => {
    const fileExt = file.name.split('.').pop()
    const fileName = `${Math.random().toString(36).substring(2)}-${Date.now()}.${fileExt}`
    const filePath = `${fileName}`

    const { error: uploadError } = await supabase.storage
        .from(bucket)
        .upload(filePath, file)

    if (uploadError) throw uploadError

    const { data } = supabase.storage
        .from(bucket)
        .getPublicUrl(filePath)

    return data.publicUrl
}
