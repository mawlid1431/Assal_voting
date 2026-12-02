import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import App from './App';
import { AdminPanel } from './pages/AdminPanel';
import { AdminLogin } from './pages/AdminLogin';
import { ThemeProvider } from './context/ThemeContext';
import { VotingScheduleProvider } from './lib/votingSchedule';
import '../styles/globals.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <ThemeProvider>
            <VotingScheduleProvider>
                <BrowserRouter>
                    <Routes>
                        <Route path="/" element={<App />} />
                        <Route path="/admin/login" element={<AdminLogin />} />
                        <Route path="/admin" element={<AdminPanel />} />
                    </Routes>
                </BrowserRouter>
            </VotingScheduleProvider>
        </ThemeProvider>
    </React.StrictMode>,
);
