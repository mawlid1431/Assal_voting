import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Edit, Trash2, Upload, Save, X, Users, Award, LogOut, Database, Download, Search, Calendar, Clock, Mail, Phone, User, Eye } from 'lucide-react';
import { votingPositionsAPI, leadershipAPI, uploadImage, type CandidateContact } from '../lib/api';
import { POSITIONS, getCandidateSlot, getPositionLabel, type PositionSlot } from '../lib/positions';
import type { VotingPosition, Leadership } from '../lib/supabase';
import { ThemeToggle } from '../../components/ThemeToggle';
import { supabase } from '../lib/supabase';
import { PersonPhoto } from '../../components/PersonPhoto';
import { VotingScheduleManager } from '../components/VotingScheduleManager';

const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');

interface VoterData {
    id: string;
    full_name: string;
    email: string;
    phone_number: string;
    created_at: string;
    president_vote?: string;
    vice_president_vote?: string;
}

export function AdminPanel() {
    const navigate = useNavigate();
    const [activeTab, setActiveTab] = useState<'candidates' | 'leadership' | 'voters' | 'schedule'>('candidates');
    const [editingId, setEditingId] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [isCheckingAuth, setIsCheckingAuth] = useState(true);
    const [userEmail, setUserEmail] = useState<string>('');

    const [candidates, setCandidates] = useState<VotingPosition[]>([]);
    const [leaders, setLeaders] = useState<Leadership[]>([]);
    const [voters, setVoters] = useState<VoterData[]>([]);
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedVoter, setSelectedVoter] = useState<VoterData | null>(null);
    const [isViewModalOpen, setIsViewModalOpen] = useState(false);

    const emptyForm = { name: '', position: '' as PositionSlot | '', role: '', image: '', email: '', phone: '' };
    const [formData, setFormData] = useState(emptyForm);
    const [contacts, setContacts] = useState<Record<string, CandidateContact>>({});
    const [imageFile, setImageFile] = useState<File | null>(null);
    const [isFormOpen, setIsFormOpen] = useState(false);
    // A ref updates instantly, so a fast double click cannot start two saves
    const saveLock = useRef(false);
    const [formError, setFormError] = useState('');
    const [toast, setToast] = useState('');

    useEffect(() => {
        checkAuth();
    }, []);

    useEffect(() => {
        if (isCheckingAuth) return;
        let timer: ReturnType<typeof setTimeout>;
        const scheduleReload = () => {
            clearTimeout(timer);
            timer = setTimeout(loadData, 400);
        };
        const channel = supabase.channel('admin-live-data');
        ['voting_positions', 'leadership', 'voters', 'candidate_rankings'].forEach(table => {
            channel.on('postgres_changes', { event: '*', schema: 'public', table }, scheduleReload);
        });
        channel.subscribe();
        return () => {
            clearTimeout(timer);
            supabase.removeChannel(channel);
        };
    }, [isCheckingAuth]);

    const checkAuth = async () => {
        try {
            const { data: { user } } = await supabase.auth.getUser();

            if (!user) {
                // Not logged in, redirect to login
                navigate('/admin/login');
                return;
            }

            setUserEmail(user.email || '');
            setIsCheckingAuth(false);
            loadData();
        } catch (error) {
            console.error('Auth check error:', error);
            navigate('/admin/login');
        }
    };

    const handleLogout = async () => {
        try {
            await supabase.auth.signOut();
            navigate('/admin/login');
        } catch (error) {
            console.error('Logout error:', error);
            alert('Failed to logout. Please try again.');
        }
    };

    const loadData = async () => {
        try {
            const [positions, leadership, candidateContacts] = await Promise.all([
                votingPositionsAPI.getAll(),
                leadershipAPI.getAll(),
                votingPositionsAPI.getContacts()
            ]);
            setCandidates(positions || []);
            setLeaders(leadership || []);
            setContacts(Object.fromEntries((candidateContacts || []).map(c => [c.candidate_id, c])));

            // Load voters data
            await loadVotersData();
        } catch (error: any) {
            console.error('Error loading data:', error);

            // More specific error messages
            if (error.message?.includes('relation') || error.message?.includes('does not exist')) {
                alert('❌ DATABASE SETUP REQUIRED\n\n' +
                    'The database tables are missing.\n\n' +
                    'STEPS TO FIX:\n' +
                    '1. Open Supabase Dashboard\n' +
                    '2. Go to SQL Editor\n' +
                    '3. Run data/setup_new_project.sql (creates tables)\n' +
                    '4. Run data/voting_rules.sql (voting rules)\n' +
                    '5. Refresh this page');
            } else if (error.message?.includes('JWT') || error.message?.includes('API key')) {
                alert('❌ AUTHENTICATION ERROR\n\n' +
                    'Cannot connect to Supabase.\n\n' +
                    'STEPS TO FIX:\n' +
                    '1. Check your .env file exists\n' +
                    '2. Verify VITE_SUPABASE_URL is correct\n' +
                    '3. Verify VITE_SUPABASE_ANON_KEY is correct\n' +
                    '4. Restart the development server');
            } else if (error.message?.includes('policy') || error.message?.includes('permission')) {
                alert('❌ PERMISSION DENIED\n\n' +
                    'Database policies are not configured.\n\n' +
                    'STEPS TO FIX:\n' +
                    '1. Open Supabase Dashboard\n' +
                    '2. Go to SQL Editor\n' +
                    '3. Run data/setup_new_project.sql\n' +
                    '4. Refresh this page');
            } else {
                alert('❌ FAILED TO LOAD DATA\n\n' +
                    'Error: ' + (error.message || 'Unknown error') + '\n\n' +
                    'TROUBLESHOOTING:\n' +
                    '1. Check browser console (F12) for details\n' +
                    '2. Verify database setup in Supabase\n' +
                    '3. Run data/setup_new_project.sql in Supabase SQL Editor\n' +
                    '4. Run data/voting_rules.sql for the voting rules\n' +
                    '5. Check .env file configuration');
            }
        }
    };

    const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            setImageFile(file);
            const reader = new FileReader();
            reader.onloadend = () => {
                setFormData({ ...formData, image: reader.result as string });
            };
            reader.readAsDataURL(file);
        }
    };

    const handleAdd = async () => {
        if (saveLock.current) return;
        const problem = validateForm();
        setFormError(problem);
        if (problem) return;

        saveLock.current = true;
        setIsLoading(true);
        try {
            let imageUrl: string | null = formData.image || null;

            if (imageFile) {
                imageUrl = await uploadImage(imageFile);
            }

            if (activeTab === 'candidates') {
                const created = await votingPositionsAPI.create({
                    name: formData.name.trim(),
                    role: getPositionLabel(formData.position),
                    position_slot: formData.position as PositionSlot,
                    image_url: imageUrl
                });
                await votingPositionsAPI.saveContact({
                    candidate_id: created.id,
                    email: formData.email,
                    phone_number: formData.phone
                });
            } else {
                await leadershipAPI.create({
                    name: formData.name,
                    role: formData.role,
                    image_url: imageUrl
                });
            }

            await loadData();
            closeForm();
            showToast(`${formData.name.trim()} was added${activeTab === 'candidates' ? ` as ${getPositionLabel(formData.position)}` : ''}.`);
        } catch (error: any) {
            console.error('Error adding:', error);
            if (error.message?.includes('policy') || error.message?.includes('permission')) {
                alert('❌ PERMISSION DENIED\n\n' +
                    'Cannot add new items.\n\n' +
                    'STEPS TO FIX:\n' +
                    '1. Open Supabase Dashboard\n' +
                    '2. Go to SQL Editor\n' +
                    '3. Run data/setup_new_project.sql\n' +
                    '4. Try again');
            } else if (error.message?.includes('Storage') || error.message?.includes('upload')) {
                alert('❌ IMAGE UPLOAD FAILED\n\n' +
                    'Cannot upload image to storage.\n\n' +
                    'STEPS TO FIX:\n' +
                    '1. Open Supabase Dashboard\n' +
                    '2. Go to SQL Editor\n' +
                    '3. Run data/setup_new_project.sql\n' +
                    '4. Try uploading again');
            } else {
                alert('❌ FAILED TO ADD\n\n' +
                    'Error: ' + (error.message || 'Unknown error') + '\n\n' +
                    'Check browser console (F12) for more details.');
            }
        } finally {
            saveLock.current = false;
            setIsLoading(false);
        }
    };

    const handleEdit = (id: string) => {
        setEditingId(id);
        setImageFile(null);
        setFormError('');
        setIsFormOpen(true);
        if (activeTab === 'candidates') {
            const candidate = candidates.find((c) => c.id === id);
            if (candidate) {
                const contact = contacts[candidate.id];
                setFormData({
                    ...emptyForm,
                    name: candidate.name,
                    position: getCandidateSlot(candidate),
                    image: candidate.image_url || '',
                    email: contact?.email || '',
                    phone: contact?.phone_number || ''
                });
            }
        } else {
            const leader = leaders.find((l) => l.id === id);
            if (leader) {
                setFormData({ ...emptyForm, name: leader.name, role: leader.role, image: leader.image_url || '' });
            }
        }
    };

    const validateForm = (): string => {
        const name = normalize(formData.name);
        if (name.replace(/[^\p{L}]/gu, '').length < 2) return 'Please enter the full name.';

        if (activeTab === 'leadership') {
            return formData.role.trim() ? '' : 'Please enter the role (for example Chairperson).';
        }

        if (!formData.position) return 'Please choose a position: President or Vice President.';

        const email = normalize(formData.email);
        const phoneDigits = formData.phone.replace(/\D/g, '');
        if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return 'The email address is not valid (e.g. name@gmail.com).';
        if (formData.phone.trim() && (phoneDigits.length < 7 || phoneDigits.length > 15)) {
            return 'The phone number must have 7 to 15 digits (e.g. +252 63 4123456).';
        }

        // The same person can only stand once, in one position
        const sameName = candidates.find(c => c.id !== editingId && normalize(c.name) === name);
        if (sameName) {
            return `${sameName.name} is already a candidate for ${getPositionLabel(getCandidateSlot(sameName))}. A person can only be a candidate once.`;
        }
        const otherContacts = Object.values(contacts).filter(c => c.candidate_id !== editingId);
        const ownerName = (id: string) => candidates.find(c => c.id === id)?.name ?? 'another candidate';
        const sameEmail = email && otherContacts.find(c => normalize(c.email || '') === email);
        if (sameEmail) return `This email is already used by ${ownerName(sameEmail.candidate_id)}.`;
        const phoneKey = phoneDigits.slice(-9);
        const samePhone = phoneKey && otherContacts.find(c => (c.phone_number || '').replace(/\D/g, '').slice(-9) === phoneKey);
        if (samePhone) return `This phone number is already used by ${ownerName(samePhone.candidate_id)}.`;

        return '';
    };

    const handleUpdate = async () => {
        if (!editingId || saveLock.current) return;
        const problem = validateForm();
        setFormError(problem);
        if (problem) return;
        saveLock.current = true;
        setIsLoading(true);
        try {
            let imageUrl: string | null = formData.image || null;

            if (imageFile) {
                imageUrl = await uploadImage(imageFile);
            }

            if (activeTab === 'candidates') {
                await votingPositionsAPI.update(editingId, {
                    name: formData.name.trim(),
                    role: getPositionLabel(formData.position),
                    position_slot: formData.position as PositionSlot,
                    image_url: imageUrl
                });
                await votingPositionsAPI.saveContact({
                    candidate_id: editingId,
                    email: formData.email,
                    phone_number: formData.phone
                });
            } else {
                await leadershipAPI.update(editingId, {
                    name: formData.name,
                    role: formData.role,
                    image_url: imageUrl
                });
            }

            await loadData();
            closeForm();
            showToast(`${formData.name.trim()} was updated.`);
        } catch (error: any) {
            console.error('Error updating:', error);
            if (error.message?.includes('policy') || error.message?.includes('permission')) {
                alert('❌ PERMISSION DENIED\n\n' +
                    'Cannot update items.\n\n' +
                    'STEPS TO FIX:\n' +
                    '1. Open Supabase Dashboard\n' +
                    '2. Go to SQL Editor\n' +
                    '3. Run data/setup_new_project.sql\n' +
                    '4. Try again');
            } else if (error.message?.includes('Storage') || error.message?.includes('upload')) {
                alert('❌ IMAGE UPLOAD FAILED\n\n' +
                    'Cannot upload image to storage.\n\n' +
                    'STEPS TO FIX:\n' +
                    '1. Open Supabase Dashboard\n' +
                    '2. Go to SQL Editor\n' +
                    '3. Run data/setup_new_project.sql\n' +
                    '4. Try uploading again');
            } else {
                alert('❌ FAILED TO UPDATE\n\n' +
                    'Error: ' + (error.message || 'Unknown error') + '\n\n' +
                    'Check browser console (F12) for more details.');
            }
        } finally {
            saveLock.current = false;
            setIsLoading(false);
        }
    };

    const handleDeleteVoter = async (voterId: string) => {
        if (!confirm('Are you sure you want to delete this voter? This will also delete all their votes.')) return;

        try {
            // Close modal if open
            setIsViewModalOpen(false);
            setSelectedVoter(null);

            const { error } = await supabase
                .from('voters')
                .delete()
                .eq('id', voterId);

            if (error) throw error;

            // Reload voters data
            await loadVotersData();

            alert('✅ Voter deleted successfully!\n\nThe voter and all their votes have been removed from the database.');
        } catch (error: any) {
            console.error('Error deleting voter:', error);

            if (error.message?.includes('policy') || error.message?.includes('permission')) {
                alert('❌ PERMISSION DENIED\n\n' +
                    'Cannot delete voter. RLS policies may be blocking this action.\n\n' +
                    'STEPS TO FIX:\n' +
                    '1. Open Supabase Dashboard\n' +
                    '2. Go to SQL Editor\n' +
                    '3. Run data/setup_new_project.sql\n' +
                    '4. Try again');
            } else {
                alert('❌ FAILED TO DELETE VOTER\n\n' +
                    'Error: ' + (error.message || 'Unknown error') + '\n\n' +
                    'Check browser console (F12) for more details.');
            }
        }
    };

    const handleDelete = async (id: string) => {
        if (!confirm('Are you sure you want to delete this item?')) return;

        try {
            if (activeTab === 'candidates') {
                await votingPositionsAPI.delete(id);
            } else {
                await leadershipAPI.delete(id);
            }
            await loadData();
            alert('Deleted successfully!');
        } catch (error: any) {
            console.error('Error deleting:', error);
            if (error.message?.includes('policy') || error.message?.includes('permission')) {
                alert('❌ PERMISSION DENIED\n\n' +
                    'Cannot delete items.\n\n' +
                    'STEPS TO FIX:\n' +
                    '1. Open Supabase Dashboard\n' +
                    '2. Go to SQL Editor\n' +
                    '3. Run data/setup_new_project.sql\n' +
                    '4. Try again');
            } else {
                alert('❌ FAILED TO DELETE\n\n' +
                    'Error: ' + (error.message || 'Unknown error') + '\n\n' +
                    'Check browser console (F12) for more details.');
            }
        }
    };

    const openAddForm = () => {
        setFormData(emptyForm);
        setImageFile(null);
        setEditingId(null);
        setFormError('');
        setIsFormOpen(true);
    };

    const closeForm = () => {
        setIsFormOpen(false);
        setFormData(emptyForm);
        setImageFile(null);
        setEditingId(null);
        setFormError('');
    };

    useEffect(() => {
        closeForm();
    }, [activeTab]);

    const showToast = (message: string) => {
        setToast(message);
        setTimeout(() => setToast(''), 3500);
    };

    useEffect(() => {
        if (!isFormOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !isLoading) closeForm();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isFormOpen, isLoading]);

    const loadVotersData = async () => {
        try {
            // Fetch voters
            const { data: votersData, error: votersError } = await supabase
                .from('voters')
                .select('*')
                .order('created_at', { ascending: false });

            if (votersError) throw votersError;

            // Fetch candidate rankings with candidate names
            const { data: rankingsData, error: rankingsError } = await supabase
                .from('candidate_rankings')
                .select(`
                    voter_id,
                    position_slot,
                    rank_order,
                    voting_positions (name)
                `)
                .order('rank_order', { ascending: true });

            if (rankingsError) throw rankingsError;

            // Process data to combine voters with their votes
            const processedVoters = votersData?.map(voter => {
                const voterRankings = rankingsData?.filter((r: any) => r.voter_id === voter.id) || [];

                const voteFor = (slot: PositionSlot) => voterRankings
                    .filter((r: any) => r.position_slot === slot)
                    .map((r: any) => r.voting_positions?.name)
                    .filter(Boolean)
                    .join(', ') || 'N/A';

                return {
                    ...voter,
                    president_vote: voteFor('president'),
                    vice_president_vote: voteFor('vice_president')
                };
            }) || [];

            setVoters(processedVoters);
        } catch (error) {
            console.error('Error fetching voters data:', error);
        }
    };

    const exportToExcel = () => {
        const filteredVoters = voters.filter(voter =>
            voter.full_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
            voter.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
            voter.phone_number.includes(searchTerm)
        );

        // Create CSV content
        const headers = ['Full Name', 'Email', 'Phone Number', 'Vote Date & Time', 'President Vote', 'Vice President Vote'];
        const csvContent = [
            headers.join(','),
            ...filteredVoters.map(voter => [
                `"${voter.full_name}"`,
                `"${voter.email}"`,
                `"${voter.phone_number}"`,
                `"${new Date(voter.created_at).toLocaleString()}"`,
                `"${voter.president_vote}"`,
                `"${voter.vice_president_vote}"`
            ].join(','))
        ].join('\n');

        // Create blob and download
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        const url = URL.createObjectURL(blob);

        link.setAttribute('href', url);
        link.setAttribute('download', `voters_data_${new Date().toISOString().split('T')[0]}.csv`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    if (isCheckingAuth) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-green-50 via-white to-red-50">
                <div className="text-center">
                    <div className="w-16 h-16 border-4 border-green-600 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
                    <p className="text-xl text-gray-700">Checking authentication...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-gradient-to-br from-green-50 via-white to-red-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 transition-colors">
            <ThemeToggle />
            {/* Header */}
            <div className="bg-gradient-to-r from-red-600 to-green-600 dark:from-red-700 dark:to-green-700 text-white py-6 px-4 shadow-lg">
                <div className="max-w-7xl mx-auto flex flex-col md:flex-row gap-4 md:justify-between md:items-center pr-12 md:pr-14">
                    <div>
                        <h1 className="text-2xl sm:text-3xl font-bold mb-2">ASSAL Admin Panel</h1>
                        <p className="text-white/90">Manage voting positions and leadership</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <button
                            onClick={() => navigate('/')}
                            className="bg-white text-red-600 px-6 py-2 rounded-lg hover:bg-gray-100 transition-colors"
                        >
                            Back to Website
                        </button>
                        <div className="flex flex-wrap items-center gap-3">
                            <span className="text-white/90 text-sm break-all">
                                {userEmail}
                            </span>
                            <button
                                onClick={handleLogout}
                                className="flex items-center gap-2 bg-red-700 text-white px-6 py-2 rounded-lg hover:bg-red-800 transition-colors"
                            >
                                <LogOut size={18} />
                                Logout
                            </button>
                        </div>

                    </div>
                </div>
            </div>

            <div className="max-w-7xl mx-auto p-4 sm:p-6">
                {/* Tabs */}
                <div className="flex flex-wrap gap-2 sm:gap-4 mb-8">
                    <button
                        onClick={() => setActiveTab('candidates')}
                        className={`flex items-center gap-2 px-4 py-2 sm:px-6 sm:py-3 text-sm sm:text-base rounded-lg transition-all ${activeTab === 'candidates'
                            ? 'bg-gradient-to-r from-red-600 to-red-700 text-white shadow-lg'
                            : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                            }`}
                    >
                        <Users size={20} />
                        Voting Positions
                    </button>
                    <button
                        onClick={() => setActiveTab('leadership')}
                        className={`flex items-center gap-2 px-4 py-2 sm:px-6 sm:py-3 text-sm sm:text-base rounded-lg transition-all ${activeTab === 'leadership'
                            ? 'bg-gradient-to-r from-green-600 to-green-700 text-white shadow-lg'
                            : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                            }`}
                    >
                        <Award size={20} />
                        Leadership & Top Management
                    </button>
                    <button
                        onClick={() => setActiveTab('voters')}
                        className={`flex items-center gap-2 px-4 py-2 sm:px-6 sm:py-3 text-sm sm:text-base rounded-lg transition-all ${activeTab === 'voters'
                            ? 'bg-gradient-to-r from-blue-600 to-blue-700 text-white shadow-lg'
                            : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                            }`}
                    >
                        <Database size={20} />
                        Manage Voters
                    </button>
                    <button
                        onClick={() => setActiveTab('schedule')}
                        className={`flex items-center gap-2 px-4 py-2 sm:px-6 sm:py-3 text-sm sm:text-base rounded-lg transition-all ${activeTab === 'schedule'
                            ? 'bg-gradient-to-r from-gray-800 to-gray-900 text-white shadow-lg'
                            : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                            }`}
                    >
                        <Clock size={20} />
                        Voting Time
                    </button>
                </div>

                {activeTab === 'schedule' ? (
                    <VotingScheduleManager />
                ) : activeTab === 'voters' ? (
                    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
                        {/* Table Header */}
                        <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
                            <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
                                Voters Data
                            </h2>

                            <div className="flex flex-col sm:flex-row gap-3 w-full md:w-auto">
                                {/* Search Bar */}
                                <div className="relative flex-1 md:w-64">
                                    <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
                                    <input
                                        type="text"
                                        placeholder="Search voters..."
                                        value={searchTerm}
                                        onChange={(e) => setSearchTerm(e.target.value)}
                                        className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-gray-700 dark:text-white"
                                    />
                                </div>

                                {/* Export Button */}
                                <button
                                    onClick={exportToExcel}
                                    className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg transition-colors"
                                >
                                    <Download className="w-5 h-5" />
                                    Export to Excel
                                </button>
                            </div>
                        </div>

                        {/* Table */}
                        {voters.length === 0 ? (
                            <div className="text-center py-12">
                                <Users className="w-16 h-16 text-gray-400 mx-auto mb-4" />
                                <p className="text-gray-600 dark:text-gray-400">No voters found</p>
                            </div>
                        ) : (
                            <>
                                <div className="overflow-x-auto">
                                    <table className="w-full">
                                        <thead>
                                            <tr className="border-b border-gray-200 dark:border-gray-700">
                                                <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700 dark:text-gray-300">
                                                    <div className="flex items-center gap-2">
                                                        <User className="w-4 h-4" />
                                                        Full Name
                                                    </div>
                                                </th>
                                                <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700 dark:text-gray-300">
                                                    <div className="flex items-center gap-2">
                                                        <Mail className="w-4 h-4" />
                                                        Email
                                                    </div>
                                                </th>
                                                <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700 dark:text-gray-300">
                                                    <div className="flex items-center gap-2">
                                                        <Phone className="w-4 h-4" />
                                                        Phone
                                                    </div>
                                                </th>
                                                <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700 dark:text-gray-300">
                                                    <div className="flex items-center gap-2">
                                                        <Calendar className="w-4 h-4" />
                                                        Date & Time
                                                    </div>
                                                </th>
                                                <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700 dark:text-gray-300">
                                                    President Vote
                                                </th>
                                                <th className="text-left py-3 px-4 text-sm font-semibold text-gray-700 dark:text-gray-300">
                                                    Vice President Vote
                                                </th>
                                                <th className="text-center py-3 px-4 text-sm font-semibold text-gray-700 dark:text-gray-300">
                                                    Actions
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {voters
                                                .filter(voter =>
                                                    voter.full_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                                                    voter.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
                                                    voter.phone_number.includes(searchTerm)
                                                )
                                                .map((voter) => (
                                                    <tr
                                                        key={voter.id}
                                                        className="border-b border-gray-100 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                                                    >
                                                        <td className="py-3 px-4 text-sm text-gray-900 dark:text-white font-medium">
                                                            {voter.full_name}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-600 dark:text-gray-400">
                                                            {voter.email}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-600 dark:text-gray-400">
                                                            {voter.phone_number}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-600 dark:text-gray-400">
                                                            {new Date(voter.created_at).toLocaleString()}
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-900 dark:text-white">
                                                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">
                                                                {voter.president_vote}
                                                            </span>
                                                        </td>
                                                        <td className="py-3 px-4 text-sm text-gray-900 dark:text-white">
                                                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200">
                                                                {voter.vice_president_vote}
                                                            </span>
                                                        </td>
                                                        <td className="py-3 px-4">
                                                            <div className="flex items-center justify-center gap-2">
                                                                <button
                                                                    onClick={() => {
                                                                        setSelectedVoter(voter);
                                                                        setIsViewModalOpen(true);
                                                                    }}
                                                                    className="p-2 bg-blue-100 text-blue-600 rounded-lg hover:bg-blue-200 transition-colors"
                                                                    title="View Details"
                                                                >
                                                                    <Eye size={18} />
                                                                </button>
                                                                <button
                                                                    onClick={() => handleDeleteVoter(voter.id)}
                                                                    className="p-2 bg-red-100 text-red-600 rounded-lg hover:bg-red-200 transition-colors"
                                                                    title="Delete Voter"
                                                                >
                                                                    <Trash2 size={18} />
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))}
                                        </tbody>
                                    </table>
                                </div>

                                {/* Results Count */}
                                <div className="mt-4 text-sm text-gray-600 dark:text-gray-400">
                                    Showing {voters.filter(voter =>
                                        voter.full_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                                        voter.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
                                        voter.phone_number.includes(searchTerm)
                                    ).length} of {voters.length} voters
                                </div>
                            </>
                        )}
                    </div>
                ) : (
                    <div className="bg-white rounded-xl shadow-lg p-4 sm:p-6">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
                            <div>
                                <h2 className="text-2xl font-bold text-gray-800">
                                    {activeTab === 'candidates' ? 'Candidates' : 'Leadership & Top Management'}
                                </h2>
                                <p className="text-sm text-gray-500">
                                    {activeTab === 'candidates'
                                        ? `${candidates.length} candidate${candidates.length === 1 ? '' : 's'} for President and Vice President`
                                        : `${leaders.length} leader${leaders.length === 1 ? '' : 's'}`}
                                </p>
                            </div>
                            <button
                                onClick={openAddForm}
                                className="flex items-center justify-center gap-2 bg-gradient-to-r from-red-600 to-green-600 text-white px-6 py-3 rounded-lg shadow-md hover:shadow-lg hover:from-red-700 hover:to-green-700 transition-all"
                            >
                                <Plus size={20} />
                                {activeTab === 'candidates' ? 'Add Candidate' : 'Add Leader'}
                            </button>
                        </div>

                        {activeTab === 'candidates' ? (
                            <div className="grid lg:grid-cols-2 gap-6">
                                {POSITIONS.map(({ slot, label, color }) => {
                                    const inSlot = candidates.filter(c => getCandidateSlot(c) === slot);
                                    return (
                                        <div key={slot} className="rounded-xl border border-gray-200 overflow-hidden">
                                            <div className={`bg-gradient-to-r ${color} text-white px-4 py-3 flex items-center justify-between`}>
                                                <h3 className="font-semibold">{label}</h3>
                                                <span className="text-sm bg-white/20 rounded-full px-3 py-0.5">{inSlot.length}</span>
                                            </div>
                                            <div className="p-3 space-y-3">
                                                {inSlot.length === 0 && (
                                                    <p className="text-sm text-gray-500 text-center py-6">No {label} candidates yet.</p>
                                                )}
                                                {inSlot.map(candidate => (
                                                    <div key={candidate.id} className="flex items-center gap-4 p-3 border border-gray-200 rounded-lg hover:shadow-md transition-shadow">
                                                        <PersonPhoto name={candidate.name} src={candidate.image_url} className="w-14 h-14 rounded-lg shrink-0" initialsClassName="text-lg" />
                                                        <div className="flex-1 min-w-0">
                                                            <h4 className="font-semibold text-gray-800 break-words">{candidate.name}</h4>
                                                            {(contacts[candidate.id]?.email || contacts[candidate.id]?.phone_number) && (
                                                                <p className="text-xs text-gray-500 break-all">
                                                                    {[contacts[candidate.id]?.email, contacts[candidate.id]?.phone_number].filter(Boolean).join(' • ')}
                                                                </p>
                                                            )}
                                                        </div>
                                                        <div className="flex gap-2 shrink-0">
                                                            <button
                                                                onClick={() => handleEdit(candidate.id)}
                                                                aria-label={`Edit ${candidate.name}`}
                                                                className="p-2 bg-blue-100 text-blue-600 rounded-lg hover:bg-blue-200 transition-colors"
                                                            >
                                                                <Edit size={18} />
                                                            </button>
                                                            <button
                                                                onClick={() => handleDelete(candidate.id)}
                                                                aria-label={`Delete ${candidate.name}`}
                                                                className="p-2 bg-red-100 text-red-600 rounded-lg hover:bg-red-200 transition-colors"
                                                            >
                                                                <Trash2 size={18} />
                                                            </button>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
                                {leaders.length === 0 && (
                                    <p className="text-sm text-gray-500 text-center py-6 sm:col-span-2 xl:col-span-3">No leaders added yet.</p>
                                )}
                                {leaders.map(leader => (
                                    <div key={leader.id} className="flex items-center gap-4 p-3 border border-gray-200 rounded-lg hover:shadow-md transition-shadow">
                                        <PersonPhoto name={leader.name} src={leader.image_url} className="w-14 h-14 rounded-lg shrink-0" initialsClassName="text-lg" />
                                        <div className="flex-1 min-w-0">
                                            <h4 className="font-semibold text-gray-800 break-words">{leader.name}</h4>
                                            <p className="text-sm text-gray-600">{leader.role}</p>
                                        </div>
                                        <div className="flex gap-2 shrink-0">
                                            <button
                                                onClick={() => handleEdit(leader.id)}
                                                aria-label={`Edit ${leader.name}`}
                                                className="p-2 bg-blue-100 text-blue-600 rounded-lg hover:bg-blue-200 transition-colors"
                                            >
                                                <Edit size={18} />
                                            </button>
                                            <button
                                                onClick={() => handleDelete(leader.id)}
                                                aria-label={`Delete ${leader.name}`}
                                                className="p-2 bg-red-100 text-red-600 rounded-lg hover:bg-red-200 transition-colors"
                                            >
                                                <Trash2 size={18} />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Add / Edit Modal */}
            <AnimatePresence>
                {isFormOpen && (
                    <motion.div
                        className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onMouseDown={(e) => { if (e.target === e.currentTarget && !isLoading) closeForm(); }}
                    >
                        <motion.form
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby="person-form-title"
                            onSubmit={(e) => { e.preventDefault(); if (editingId) { handleUpdate(); } else { handleAdd(); } }}
                            className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto"
                            initial={{ opacity: 0, y: 30, scale: 0.97 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 30, scale: 0.97 }}
                            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                        >
                            <div className="sticky top-0 z-10 bg-gradient-to-r from-red-600 to-green-600 text-white px-6 py-4 flex items-center justify-between">
                                <h2 id="person-form-title" className="text-xl font-bold">
                                    {editingId ? 'Edit' : 'Add'} {activeTab === 'candidates' ? 'Candidate' : 'Leader'}
                                </h2>
                                <button
                                    type="button"
                                    onClick={closeForm}
                                    disabled={isLoading}
                                    aria-label="Close"
                                    className="p-1 rounded-full hover:bg-white/20 transition-colors disabled:opacity-50"
                                >
                                    <X size={22} />
                                </button>
                            </div>

                            <div className="p-6 space-y-5">
                                {/* Photo */}
                                <div className="flex items-center gap-4">
                                    <PersonPhoto
                                        name={formData.name || '?'}
                                        src={formData.image || null}
                                        className="w-20 h-20 rounded-xl shrink-0"
                                        initialsClassName="text-2xl"
                                    />
                                    <div className="space-y-2">
                                        <label className="inline-flex items-center gap-2 px-4 py-2 bg-gray-100 hover:bg-gray-200 rounded-lg cursor-pointer transition-colors text-sm font-medium text-gray-700">
                                            <Upload size={18} />
                                            {formData.image ? 'Change photo' : 'Upload photo'}
                                            <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
                                        </label>
                                        {formData.image ? (
                                            <button
                                                type="button"
                                                onClick={() => { setFormData({ ...formData, image: '' }); setImageFile(null); }}
                                                className="block text-sm text-red-600 hover:underline"
                                            >
                                                Remove photo
                                            </button>
                                        ) : (
                                            <p className="text-xs text-gray-500">Optional. Initials are shown if there is no photo.</p>
                                        )}
                                    </div>
                                </div>

                                {/* Name */}
                                <div>
                                    <label htmlFor="person-name" className="block text-sm font-medium text-gray-700 mb-2">
                                        Full name <span className="text-red-600">*</span>
                                    </label>
                                    <input
                                        id="person-name"
                                        type="text"
                                        autoFocus
                                        value={formData.name}
                                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                                        className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                                        placeholder="e.g. Ali Hassan"
                                    />
                                </div>

                                {activeTab === 'candidates' ? (
                                    <>
                                        {/* Position */}
                                        <div>
                                            <span className="block text-sm font-medium text-gray-700 mb-2">
                                                Position <span className="text-red-600">*</span>
                                            </span>
                                            <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Position">
                                                {POSITIONS.map(p => {
                                                    const selected = formData.position === p.slot;
                                                    return (
                                                        <button
                                                            key={p.slot}
                                                            type="button"
                                                            role="radio"
                                                            aria-checked={selected}
                                                            onClick={() => setFormData({ ...formData, position: p.slot })}
                                                            className={`px-4 py-3 rounded-lg border-2 font-semibold transition-all ${selected
                                                                ? `bg-gradient-to-r ${p.color} text-white border-transparent shadow-md`
                                                                : 'bg-white text-gray-700 border-gray-300 hover:border-gray-400'
                                                                }`}
                                                        >
                                                            {p.label}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Private identity */}
                                        <div className="space-y-4 rounded-lg border border-yellow-300 bg-yellow-50 p-4">
                                            <p className="text-sm text-yellow-800">
                                                <strong>Private, admins only.</strong> A candidate cannot vote in their own race. They are recognised by name, and also by this email and phone number if you add them.
                                            </p>
                                            <div>
                                                <label htmlFor="person-phone" className="block text-sm font-medium text-gray-700 mb-2">
                                                    Phone number <span className="text-gray-500 font-normal">(optional)</span>
                                                </label>
                                                <input
                                                    id="person-phone"
                                                    type="tel"
                                                    value={formData.phone}
                                                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                                                    className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent bg-white"
                                                    placeholder="+252 63 4123456"
                                                />
                                            </div>
                                            <div>
                                                <label htmlFor="person-email" className="block text-sm font-medium text-gray-700 mb-2">
                                                    Email <span className="text-gray-500 font-normal">(optional)</span>
                                                </label>
                                                <input
                                                    id="person-email"
                                                    type="email"
                                                    value={formData.email}
                                                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                                    className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent bg-white"
                                                    placeholder="candidate@email.com"
                                                />
                                            </div>
                                        </div>
                                    </>
                                ) : (
                                    <div>
                                        <label htmlFor="person-role" className="block text-sm font-medium text-gray-700 mb-2">
                                            Role <span className="text-red-600">*</span>
                                        </label>
                                        <input
                                            id="person-role"
                                            type="text"
                                            value={formData.role}
                                            onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                                            className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                                            placeholder="e.g. Chairperson"
                                        />
                                    </div>
                                )}

                                {formError && (
                                    <div role="alert" className="rounded-lg border-2 border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                                        {formError}
                                    </div>
                                )}

                                <div className="flex flex-col-reverse sm:flex-row gap-3 pt-2">
                                    <button
                                        type="button"
                                        onClick={closeForm}
                                        disabled={isLoading}
                                        className="sm:w-32 px-6 py-3 rounded-lg border-2 border-gray-300 text-gray-700 hover:bg-gray-50 transition-colors disabled:opacity-50"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={isLoading}
                                        className="flex-1 flex items-center justify-center gap-2 bg-gradient-to-r from-red-600 to-green-600 text-white px-6 py-3 rounded-lg hover:from-red-700 hover:to-green-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        {editingId ? <Save size={20} /> : <Plus size={20} />}
                                        {isLoading
                                            ? (editingId ? 'Saving...' : 'Adding...')
                                            : `${editingId ? 'Save' : 'Add'} ${activeTab === 'candidates' ? 'Candidate' : 'Leader'}`}
                                    </button>
                                </div>
                            </div>
                        </motion.form>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Success message */}
            <AnimatePresence>
                {toast && (
                    <motion.div
                        role="status"
                        className="fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 bg-green-600 text-white px-5 py-3 rounded-lg shadow-xl text-sm font-medium"
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 20 }}
                    >
                        {toast}
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Voter Details View Modal */}
            {isViewModalOpen && selectedVoter && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
                    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
                        {/* Modal Header */}
                        <div className="sticky top-0 bg-gradient-to-r from-blue-600 to-purple-600 text-white p-6 rounded-t-xl">
                            <div className="flex justify-between items-center">
                                <h3 className="text-2xl font-bold">Voter Details</h3>
                                <button
                                    onClick={() => {
                                        setIsViewModalOpen(false);
                                        setSelectedVoter(null);
                                    }}
                                    className="p-2 hover:bg-white/20 rounded-lg transition-colors"
                                >
                                    <X size={24} />
                                </button>
                            </div>
                        </div>

                        {/* Modal Body */}
                        <div className="p-6 space-y-6">
                            {/* Personal Information */}
                            <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
                                <h4 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                                    <User className="w-5 h-5" />
                                    Personal Information
                                </h4>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div>
                                        <p className="text-sm text-gray-600 dark:text-gray-400">Full Name</p>
                                        <p className="text-base font-medium text-gray-900 dark:text-white">{selectedVoter.full_name}</p>
                                    </div>
                                    <div>
                                        <p className="text-sm text-gray-600 dark:text-gray-400">Email</p>
                                        <p className="text-base font-medium text-gray-900 dark:text-white">{selectedVoter.email}</p>
                                    </div>
                                    <div>
                                        <p className="text-sm text-gray-600 dark:text-gray-400">Phone Number</p>
                                        <p className="text-base font-medium text-gray-900 dark:text-white">{selectedVoter.phone_number}</p>
                                    </div>
                                    <div>
                                        <p className="text-sm text-gray-600 dark:text-gray-400">Voted At</p>
                                        <p className="text-base font-medium text-gray-900 dark:text-white">
                                            {new Date(selectedVoter.created_at).toLocaleString()}
                                        </p>
                                    </div>
                                </div>
                            </div>

                            {/* Voting Choices */}
                            <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
                                <h4 className="text-lg font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
                                    <Award className="w-5 h-5" />
                                    Voting Choices
                                </h4>
                                <div className="space-y-3">
                                    {selectedVoter.president_vote && (
                                        <div className="flex items-center justify-between p-3 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
                                            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">President</span>
                                            <span className="px-3 py-1 bg-blue-600 text-white rounded-full text-sm font-medium">
                                                {selectedVoter.president_vote}
                                            </span>
                                        </div>
                                    )}
                                    {selectedVoter.vice_president_vote && (
                                        <div className="flex items-center justify-between p-3 bg-purple-50 dark:bg-purple-900/20 rounded-lg">
                                            <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Vice President</span>
                                            <span className="px-3 py-1 bg-purple-600 text-white rounded-full text-sm font-medium">
                                                {selectedVoter.vice_president_vote}
                                            </span>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Voter ID */}
                            <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
                                <h4 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">Voter ID</h4>
                                <p className="text-xs font-mono text-gray-600 dark:text-gray-400 break-all">{selectedVoter.id}</p>
                            </div>
                        </div>

                        {/* Modal Footer */}
                        <div className="sticky bottom-0 bg-gray-100 dark:bg-gray-700 p-4 rounded-b-xl flex justify-end gap-3">
                            <button
                                onClick={() => handleDeleteVoter(selectedVoter.id)}
                                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors flex items-center gap-2"
                            >
                                <Trash2 size={18} />
                                Delete Voter
                            </button>
                            <button
                                onClick={() => {
                                    setIsViewModalOpen(false);
                                    setSelectedVoter(null);
                                }}
                                className="px-4 py-2 bg-gray-600 hover:bg-gray-700 text-white rounded-lg transition-colors"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
