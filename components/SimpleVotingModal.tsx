import { motion, AnimatePresence } from 'framer-motion';
import { X, CheckCircle, User, Phone, Mail, Vote, AlertCircle, Ban, Loader2 } from 'lucide-react';
import { useState, useMemo, useRef } from 'react';
import type { VotingPosition } from '../src/lib/supabase';
import { votingAPI, type VoteCheckResult } from '../src/lib/api';
import { POSITIONS, groupBySlot, getPositionLabel, type PositionSlot } from '../src/lib/positions';
import { PersonPhoto } from './PersonPhoto';

interface SimpleVotingModalProps {
    isOpen: boolean;
    onClose: () => void;
    positions: VotingPosition[];
}

type Field = 'fullName' | 'email' | 'phoneNumber';
type FieldErrors = Partial<Record<Field, string>>;

const SERVER_FIELD: Record<string, Field> = {
    full_name: 'fullName',
    email: 'email',
    phone_number: 'phoneNumber',
};

const FIELD_LABEL: Record<Field, string> = {
    fullName: 'full name',
    email: 'email address',
    phoneNumber: 'phone number',
};

function validateLocally(form: Record<Field, string>): FieldErrors {
    const errors: FieldErrors = {};
    const name = form.fullName.trim().replace(/\s+/g, ' ');
    const digits = form.phoneNumber.replace(/\D/g, '');

    const nameParts = name.split(' ');
    if (nameParts.length < 2 || nameParts.some(part => part.replace(/[^\p{L}]/gu, '').length < 2)) {
        errors.fullName = 'Please enter your full name: first name and last name, each at least 2 letters (e.g. Ali Hassan).';
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) {
        errors.email = 'Please enter a valid email address, for example name@gmail.com.';
    }
    if (!/^[+0-9 ()-]+$/.test(form.phoneNumber.trim()) || digits.length < 7 || digits.length > 15) {
        errors.phoneNumber = 'Please enter a valid phone number (7 to 15 digits, e.g. +252 63 4123456).';
    }
    return errors;
}

function describeResult(result: VoteCheckResult): { title: string; message: string; fieldErrors: FieldErrors } {
    const fieldErrors: FieldErrors = {};
    switch (result.code) {
        case 'INVALID_NAME':
            fieldErrors.fullName = 'Please enter your full name: first name and last name, each at least 2 letters (e.g. Ali Hassan).';
            return { title: 'Check your name', message: 'Your full name is not valid.', fieldErrors };
        case 'INVALID_EMAIL':
            fieldErrors.email = 'Please enter a valid email address.';
            return { title: 'Check your email', message: 'Your email address is not valid.', fieldErrors };
        case 'INVALID_PHONE':
            fieldErrors.phoneNumber = 'Please enter a valid phone number (7 to 15 digits).';
            return { title: 'Check your phone number', message: 'Your phone number is not valid.', fieldErrors };
        case 'ALREADY_VOTED': {
            const fields = (result.fields || []).map(f => SERVER_FIELD[f]).filter(Boolean);
            fields.forEach(f => {
                fieldErrors[f] = `This ${FIELD_LABEL[f]} has already been used to vote.`;
            });
            const used = fields.map(f => FIELD_LABEL[f]);
            const usedText = used.length > 1
                ? `${used.slice(0, -1).join(', ')} and ${used[used.length - 1]}`
                : used[0];
            const when = result.voted_at ? ` on ${new Date(result.voted_at).toLocaleString()}` : '';
            return {
                title: 'You have already voted',
                message: usedText
                    ? `The ${usedText} you entered ${used.length > 1 ? 'were' : 'was'} already used to vote${when}. Each person can vote only once, so this vote cannot be accepted.`
                    : 'A vote with these details already exists. Each person can vote only once.',
                fieldErrors,
            };
        }
        case 'CANDIDATE_NO_POSITIONS':
            return {
                title: 'Candidates cannot vote in their own race',
                message: `You are registered as a candidate (${result.candidate_name ?? 'candidate'}) for ${(result.blocked_positions || []).map(getPositionLabel).join(', ')}. You cannot vote in your own race, and there are no other positions left for you to vote in.`,
                fieldErrors,
            };
        case 'CANDIDATE_OWN_POSITION':
            return {
                title: 'Candidates cannot vote in their own race',
                message: `You are a candidate for ${getPositionLabel(result.position ?? '')}, so you cannot vote for yourself or for the other candidates in that position. Remove that choice and submit again.`,
                fieldErrors,
            };
        case 'INVALID_VOTE':
            return {
                title: 'Your selection is out of date',
                message: `The candidate you picked for ${getPositionLabel(result.position ?? '')} is no longer available. Please close this window, refresh the page, and vote again.`,
                fieldErrors,
            };
        case 'VOTING_NOT_OPEN':
            return { title: 'Voting has not started yet', message: 'Voting has not opened yet. Please wait for the countdown to finish, then try again.', fieldErrors };
        case 'VOTING_CLOSED':
            return { title: 'Voting has ended', message: 'Sorry, voting is closed. Votes can no longer be submitted.', fieldErrors };
        case 'NO_VOTES':
            return { title: 'No candidate selected', message: 'Please select at least one candidate before submitting.', fieldErrors };
        default:
            return { title: 'Vote not accepted', message: 'Your vote could not be accepted. Please try again.', fieldErrors };
    }
}

export function SimpleVotingModal({ isOpen, onClose, positions }: SimpleVotingModalProps) {
    const [step, setStep] = useState(1);
    const [formData, setFormData] = useState<Record<Field, string>>({ fullName: '', phoneNumber: '', email: '' });
    const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
    const [banner, setBanner] = useState<{ title: string; message: string } | null>(null);
    const [isBusy, setIsBusy] = useState(false);
    // Set synchronously so a second click in the same frame is ignored before React re-renders
    const requestInFlight = useRef(false);
    const hasSubmitted = useRef(false);
    const [blockedPositions, setBlockedPositions] = useState<PositionSlot[]>([]);
    const [selectedVotes, setSelectedVotes] = useState<Partial<Record<PositionSlot, string>>>({});

    const groupedPositions = useMemo(() => groupBySlot(positions), [positions]);

    const voterDetails = () => ({
        fullName: formData.fullName.trim().replace(/\s+/g, ' '),
        email: formData.email.trim().toLowerCase(),
        phoneNumber: formData.phoneNumber.trim(),
    });

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const name = e.target.name as Field;
        setFormData({ ...formData, [name]: e.target.value });
        setFieldErrors(prev => ({ ...prev, [name]: undefined }));
        setBanner(null);
    };

    const handleSelectCandidate = (slot: PositionSlot, candidateId: string) => {
        if (blockedPositions.includes(slot)) return;
        setBanner(null);
        setSelectedVotes(prev => ({
            ...prev,
            [slot]: prev[slot] === candidateId ? undefined : candidateId,
        }));
    };

    const showResultError = (result: VoteCheckResult) => {
        const { title, message, fieldErrors: errors } = describeResult(result);
        setBanner({ title, message });
        setFieldErrors(errors);
        if (Object.keys(errors).length > 0 || result.code === 'CANDIDATE_NO_POSITIONS') {
            setStep(1);
        }
    };

    const handleCheckVoter = async () => {
        if (requestInFlight.current) return;
        const localErrors = validateLocally(formData);
        setFieldErrors(localErrors);
        if (Object.keys(localErrors).length > 0) {
            setBanner({ title: 'Please fix the highlighted fields', message: 'Some of your details are missing or not valid.' });
            return;
        }

        requestInFlight.current = true;
        setIsBusy(true);
        setBanner(null);
        try {
            const result = await votingAPI.checkEligibility(voterDetails());
            if (!result.ok) {
                showResultError(result);
                return;
            }
            const blocked = result.blocked_positions || [];
            setBlockedPositions(blocked);
            setSelectedVotes(prev => {
                const next = { ...prev };
                blocked.forEach(slot => delete next[slot]);
                return next;
            });
            setStep(2);
        } catch (error) {
            console.error('Error checking voter:', error);
            setBanner({
                title: 'Could not check your details',
                message: 'We could not reach the voting server, so we cannot confirm you have not voted yet. Please check your internet connection and try again.',
            });
        } finally {
            requestInFlight.current = false;
            setIsBusy(false);
        }
    };

    const handleSubmit = async () => {
        if (requestInFlight.current || hasSubmitted.current) return;
        requestInFlight.current = true;
        setIsBusy(true);
        setBanner(null);
        try {
            const votes = Object.fromEntries(
                Object.entries(selectedVotes).filter(([, candidateId]) => candidateId)
            ) as Partial<Record<PositionSlot, string>>;

            const result = await votingAPI.submitVote(voterDetails(), votes);
            if (!result.ok) {
                showResultError(result);
                return;
            }

            hasSubmitted.current = true;
            setStep(4);
            setTimeout(() => handleClose(), 4000);
        } catch (error) {
            console.error('Error submitting vote:', error);
            setBanner({
                title: 'Your vote was not submitted',
                message: 'Something went wrong while saving your vote (for example a lost internet connection). Nothing was recorded, so you can safely press Submit again.',
            });
        } finally {
            requestInFlight.current = false;
            setIsBusy(false);
        }
    };

    const handleClose = () => {
        if (requestInFlight.current) return;
        hasSubmitted.current = false;
        setStep(1);
        setFormData({ fullName: '', phoneNumber: '', email: '' });
        setFieldErrors({});
        setBanner(null);
        setBlockedPositions([]);
        setSelectedVotes({});
        setIsBusy(false);
        onClose();
    };

    const isStep1Filled = formData.fullName.trim() && formData.phoneNumber.trim() && formData.email.trim();
    const hasAnyVotes = Object.values(selectedVotes).some(Boolean);
    const availablePositions = POSITIONS.filter(p => groupedPositions[p.slot].length > 0);

    const inputClass = (field: Field) =>
        `w-full px-4 py-3 border-2 rounded-lg focus:outline-none transition-colors ${fieldErrors[field]
            ? 'border-red-500 bg-red-50 focus:border-red-600'
            : 'border-gray-300 focus:border-green-600'}`;

    const renderFieldError = (field: Field) =>
        fieldErrors[field] && (
            <p className="mt-1 text-sm text-red-600 flex items-center gap-1">
                <AlertCircle size={14} /> {fieldErrors[field]}
            </p>
        );

    return (
        <AnimatePresence>
            {isOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={isBusy ? undefined : handleClose}
                        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
                    />

                    <motion.div
                        initial={{ opacity: 0, scale: 0.9, y: 20 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.9, y: 20 }}
                        className="relative bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto"
                    >
                        <div className="sticky top-0 bg-gradient-to-r from-red-600 to-green-600 text-white p-6 rounded-t-2xl z-10">
                            <button
                                onClick={handleClose}
                                disabled={isBusy}
                                className="absolute top-4 right-4 text-white hover:bg-white/20 rounded-full p-2 transition-colors disabled:opacity-50"
                            >
                                <X size={24} />
                            </button>
                            <h2 className="text-2xl mb-2">Cast Your Vote</h2>
                            {step <= 3 && <p className="text-sm text-white/90">Step {step} of 3</p>}
                        </div>

                        <div className="p-6">
                            {banner && (
                                <div className="mb-6 bg-red-50 border-2 border-red-300 rounded-lg p-4 flex gap-3" role="alert">
                                    <AlertCircle className="text-red-600 shrink-0 mt-0.5" size={22} />
                                    <div>
                                        <p className="font-semibold text-red-800">{banner.title}</p>
                                        <p className="text-sm text-red-700 mt-1">{banner.message}</p>
                                    </div>
                                </div>
                            )}

                            {availablePositions.length === 0 && step < 4 && (
                                <div className="text-center py-10">
                                    <p className="text-xl text-black mb-2">Voting has not opened yet</p>
                                    <p className="text-gray-600">No candidates have been added yet. Please come back once the President and Vice President candidates are announced.</p>
                                </div>
                            )}

                            {/* Step 1: Personal Information */}
                            {step === 1 && availablePositions.length > 0 && (
                                <motion.div
                                    initial={{ opacity: 0, x: 20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: -20 }}
                                    className="space-y-4"
                                >
                                    <h3 className="text-xl mb-1 text-black">Your Information</h3>
                                    <p className="text-sm text-gray-600 mb-4">
                                        Each person can vote only once. Your full name, email, and phone number are each checked, and none of them can be used for a second vote.
                                    </p>

                                    <div>
                                        <label className="block text-sm mb-2 text-gray-700">
                                            <User className="inline w-4 h-4 mr-2" />
                                            Full Name *
                                        </label>
                                        <input
                                            type="text"
                                            name="fullName"
                                            value={formData.fullName}
                                            onChange={handleInputChange}
                                            placeholder="Enter your full name"
                                            autoComplete="name"
                                            className={inputClass('fullName')}
                                            required
                                        />
                                        {renderFieldError('fullName')}
                                    </div>

                                    <div>
                                        <label className="block text-sm mb-2 text-gray-700">
                                            <Phone className="inline w-4 h-4 mr-2" />
                                            Phone Number *
                                        </label>
                                        <input
                                            type="tel"
                                            name="phoneNumber"
                                            value={formData.phoneNumber}
                                            onChange={handleInputChange}
                                            placeholder="e.g. +252 63 4123456"
                                            autoComplete="tel"
                                            className={inputClass('phoneNumber')}
                                            required
                                        />
                                        {renderFieldError('phoneNumber')}
                                    </div>

                                    <div>
                                        <label className="block text-sm mb-2 text-gray-700">
                                            <Mail className="inline w-4 h-4 mr-2" />
                                            Email Address *
                                        </label>
                                        <input
                                            type="email"
                                            name="email"
                                            value={formData.email}
                                            onChange={handleInputChange}
                                            placeholder="Enter your email"
                                            autoComplete="email"
                                            className={inputClass('email')}
                                            required
                                        />
                                        {renderFieldError('email')}
                                    </div>

                                    <button
                                        onClick={handleCheckVoter}
                                        disabled={!isStep1Filled || isBusy}
                                        className="w-full bg-gradient-to-r from-red-600 to-green-600 text-white py-3 rounded-lg hover:from-red-700 hover:to-green-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                                    >
                                        {isBusy && <Loader2 className="animate-spin" size={18} />}
                                        {isBusy ? 'Checking your details...' : 'Next: Select Candidates'}
                                    </button>
                                </motion.div>
                            )}

                            {/* Step 2: Select Candidates */}
                            {step === 2 && (
                                <motion.div
                                    initial={{ opacity: 0, x: 20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: -20 }}
                                    className="space-y-6"
                                >
                                    <div className="mb-4">
                                        <h3 className="text-xl text-black mb-2">Select Your Candidates</h3>
                                        <p className="text-sm text-gray-600">
                                            Pick one candidate per position. You can skip a position, but you must pick at least one.
                                        </p>
                                    </div>

                                    {availablePositions.map(({ slot, label, color }) => {
                                        const candidates = groupedPositions[slot];
                                        const isBlocked = blockedPositions.includes(slot);

                                        return (
                                            <div key={slot} className={`border-2 rounded-lg p-4 ${isBlocked ? 'border-gray-200 bg-gray-100' : 'border-gray-300 bg-gray-50'}`}>
                                                <div className={`bg-gradient-to-r ${color} text-white px-4 py-2 rounded-lg mb-4 text-center font-semibold ${isBlocked ? 'opacity-50' : ''}`}>
                                                    {label}
                                                </div>

                                                {isBlocked && (
                                                    <div className="mb-4 bg-yellow-50 border-2 border-yellow-300 rounded-lg p-3 flex gap-2 text-sm text-yellow-800">
                                                        <Ban size={18} className="shrink-0 mt-0.5" />
                                                        <span>
                                                            You are a candidate for <strong>{label}</strong>, so you cannot vote in this race, either for yourself or for the other {label} candidates. You can still vote for the other positions.
                                                        </span>
                                                    </div>
                                                )}

                                                <div className={`grid grid-cols-2 md:grid-cols-3 gap-3 ${isBlocked ? 'opacity-40 pointer-events-none' : ''}`}>
                                                    {candidates.map(candidate => {
                                                        const isSelected = selectedVotes[slot] === candidate.id;
                                                        return (
                                                            <motion.div
                                                                key={candidate.id}
                                                                whileHover={isBlocked ? undefined : { scale: 1.02 }}
                                                                whileTap={isBlocked ? undefined : { scale: 0.98 }}
                                                                onClick={() => handleSelectCandidate(slot, candidate.id)}
                                                                className={`rounded-lg overflow-hidden transition-all ${isBlocked ? 'cursor-not-allowed border-2 border-gray-300' : 'cursor-pointer'} ${isSelected
                                                                    ? 'ring-4 ring-green-500 shadow-lg'
                                                                    : 'border-2 border-gray-300 hover:border-green-400'
                                                                    }`}
                                                            >
                                                                <div className="aspect-[3/4] overflow-hidden bg-gray-200">
                                                                    <PersonPhoto name={candidate.name} src={candidate.image_url} className="w-full h-full" initialsClassName="text-5xl" />
                                                                </div>
                                                                <div className="bg-white p-3 text-center">
                                                                    <h4 className="text-sm font-semibold text-black mb-1">{candidate.name}</h4>
                                                                    {isSelected && (
                                                                        <div className="flex items-center justify-center gap-1 text-green-600 text-xs">
                                                                            <CheckCircle size={14} />
                                                                            <span>Selected</span>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </motion.div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        );
                                    })}

                                    <div className="bg-blue-50 border-2 border-blue-200 rounded-lg p-4">
                                        <p className="text-sm text-blue-800">
                                            💡 <strong>Tip:</strong> Click a candidate to select them. Click again to remove your choice.
                                        </p>
                                    </div>

                                    <div className="flex gap-3">
                                        <button
                                            onClick={() => { setBanner(null); setStep(1); }}
                                            className="flex-1 bg-gray-200 text-gray-700 py-3 rounded-lg hover:bg-gray-300 transition-all"
                                        >
                                            Back
                                        </button>
                                        <button
                                            onClick={() => { setBanner(null); setStep(3); }}
                                            disabled={!hasAnyVotes}
                                            className="flex-1 bg-gradient-to-r from-red-600 to-green-600 text-white py-3 rounded-lg hover:from-red-700 hover:to-green-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                            {hasAnyVotes ? 'Next: Review' : 'Select at least one candidate'}
                                        </button>
                                    </div>
                                </motion.div>
                            )}

                            {/* Step 3: Confirmation */}
                            {step === 3 && (
                                <motion.div
                                    initial={{ opacity: 0, x: 20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: -20 }}
                                    className="space-y-4"
                                >
                                    <h3 className="text-xl mb-4 text-black">Confirm Your Votes</h3>

                                    <div className="bg-gradient-to-br from-red-50 to-green-50 border-2 border-green-600 rounded-lg p-6 space-y-4">
                                        <div>
                                            <p className="text-sm text-gray-600">Voter</p>
                                            <p className="text-black font-semibold">{voterDetails().fullName}</p>
                                            <p className="text-sm text-gray-600">{voterDetails().email}</p>
                                            <p className="text-sm text-gray-600">{voterDetails().phoneNumber}</p>
                                        </div>

                                        <div className="pt-3 border-t-2 border-green-200">
                                            <p className="text-sm text-gray-600 mb-3 font-semibold">Your Votes</p>
                                            <div className="space-y-3">
                                                {availablePositions.map(({ slot, label, color }) => {
                                                    const candidate = positions.find(p => p.id === selectedVotes[slot]);

                                                    return (
                                                        <div key={slot} className="bg-white p-4 rounded-lg border-2 border-gray-200">
                                                            <div className={`bg-gradient-to-r ${color} text-white px-3 py-1 rounded text-xs font-semibold mb-2 inline-block`}>
                                                                {label}
                                                            </div>
                                                            {candidate ? (
                                                                <div className="flex items-center gap-3">
                                                                    <div className="w-16 h-16 rounded-lg overflow-hidden bg-gray-200">
                                                                        <PersonPhoto name={candidate.name} src={candidate.image_url} className="w-full h-full" initialsClassName="text-lg" />
                                                                    </div>
                                                                    <p className="flex-1 text-black font-semibold">{candidate.name}</p>
                                                                    <CheckCircle className="text-green-600" size={24} />
                                                                </div>
                                                            ) : (
                                                                <p className="text-sm text-gray-500 italic">
                                                                    {blockedPositions.includes(slot)
                                                                        ? 'Not allowed: you are a candidate in this race'
                                                                        : 'No vote (skipped)'}
                                                                </p>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="bg-red-50 border-2 border-red-200 rounded-lg p-4">
                                        <p className="text-sm text-red-800">
                                            <strong>⚠️ Are you sure?</strong> Once submitted, your vote cannot be changed, and your name, email, and phone number cannot be used to vote again.
                                        </p>
                                    </div>

                                    <div className="flex gap-3">
                                        <button
                                            onClick={() => { setBanner(null); setStep(2); }}
                                            disabled={isBusy}
                                            className="flex-1 bg-gray-200 text-gray-700 py-3 rounded-lg hover:bg-gray-300 transition-all disabled:opacity-50"
                                        >
                                            Back
                                        </button>
                                        <button
                                            onClick={handleSubmit}
                                            disabled={isBusy}
                                            className="flex-1 bg-gradient-to-r from-red-600 to-green-600 text-white py-3 rounded-lg hover:from-red-700 hover:to-green-700 transition-all flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                                        >
                                            {isBusy ? <Loader2 className="animate-spin" size={20} /> : <Vote size={20} />}
                                            {isBusy ? 'Submitting...' : 'Submit Vote'}
                                        </button>
                                    </div>
                                </motion.div>
                            )}

                            {/* Step 4: Success */}
                            {step === 4 && (
                                <motion.div
                                    initial={{ opacity: 0, scale: 0.9 }}
                                    animate={{ opacity: 1, scale: 1 }}
                                    className="text-center py-8"
                                >
                                    <motion.div
                                        initial={{ scale: 0.6, opacity: 0 }}
                                        animate={{ scale: 1, opacity: 1 }}
                                        transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                                        className="mx-auto mb-4 flex h-24 w-24 items-center justify-center rounded-full bg-green-100"
                                    >
                                        <CheckCircle size={64} strokeWidth={2.5} color="#16a34a" />
                                    </motion.div>
                                    <h3 className="text-2xl mb-2 text-black">Vote Submitted!</h3>
                                    <p className="text-gray-700">
                                        Thank you for participating in ASSAL Community voting.
                                    </p>
                                    <p className="text-sm text-gray-600 mt-4">
                                        This window will close automatically...
                                    </p>
                                </motion.div>
                            )}
                        </div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>
    );
}
