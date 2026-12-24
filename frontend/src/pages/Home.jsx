
import React, { useContext, useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { AuthContext } from '../contexts/AuthContext';
import withAuth from '../utils/withAuth';
import UserMenu from '../components/UserMenu';
import CreateMeetingModal from '../components/CreateMeetingModal';
import { extractMeetingCode } from '../utils/meetingCode';
import { fetchMeetingPreview } from '../utils/meetingApi';

function Home() {
  const navigate = useNavigate();
  const location = useLocation();
  // One-time notice passed after sign-up (Task 1.1 verify-email message).
  const [notice, setNotice] = useState(location.state?.message || "");
  const [meetingCode, setMeetingCode] = useState("");
  const [joinError, setJoinError] = useState("");
  const [joiningMeeting, setJoiningMeeting] = useState(false);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [newMeetingMenuOpen, setNewMeetingMenuOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [creatingMeeting, setCreatingMeeting] = useState(false);
  const [createError, setCreateError] = useState("");
  const newMeetingMenuRef = useRef(null);
  const { addToUserHistory, createInstantMeeting } = useContext(AuthContext);

  // Update time every second
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Close the "New meeting" menu when clicking outside or pressing Escape.
  useEffect(() => {
    if (!newMeetingMenuOpen) return;
    const handleClickOutside = (event) => {
      if (newMeetingMenuRef.current && !newMeetingMenuRef.current.contains(event.target)) {
        setNewMeetingMenuOpen(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === "Escape") {
        setNewMeetingMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [newMeetingMenuOpen]);

  const handleJoinVideoCall = async () => {
    if (!meetingCode.trim() || joiningMeeting) return;
    const code = extractMeetingCode(meetingCode);
    if (!code) {
      setJoinError("Invalid meeting code.");
      return;
    }
    setJoinError("");
    setJoiningMeeting(true);
    try {
      const res = await fetchMeetingPreview(code);
      if (!res.ok) {
        setJoinError(res.message);
        return;
      }
      try {
        await addToUserHistory(code);
      } catch (err) {
        // An ended session has already been sent to Sign In.
        if (err?.sessionEnded) return;
        throw err;
      }
      navigate(`/${code}`, { state: { preview: res.preview } });
    } finally {
      setJoiningMeeting(false);
    }
  };

  const handleStartInstantMeeting = async () => {
    if (creatingMeeting) return;
    setCreateError("");
    setCreatingMeeting(true);
    try {
      const data = await createInstantMeeting();
      const meeting = data?.meeting;
      if (!meeting?.code) {
        setCreateError("Could not start a meeting right now. Please try again.");
        return;
      }
      setNewMeetingMenuOpen(false);
      navigate(`/${meeting.code}`, {
        state: { meeting, isHost: true },
      });
    } catch (err) {
      if (err?.sessionEnded) return;
      const message =
        err?.response?.data?.message ||
        (!err?.response
          ? "You appear to be offline. Please try again."
          : "Something went wrong. Please try again shortly.");
      setCreateError(message);
    } finally {
      setCreatingMeeting(false);
    }
  };

  const handleKeyPress = (e) => {
    if (e.key === 'Enter') {
      handleJoinVideoCall();
    }
  };

  return (
    <div className="min-h-screen bg-white">
      {/* Navigation - Matching Landing Page Style */}
      <nav className="fixed w-full top-0 z-50 bg-black/95 backdrop-blur-md border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-20">
            {/* Logo */}
            <div 
              className="flex items-center gap-3 cursor-pointer"
              onClick={() => navigate("/")}
            >
              <img 
                src="/logo_2.svg" 
                alt="Loop Talk Logo" 
                className="h-10 w-auto object-contain"
              />
              <h2 className="text-2xl font-bold text-white">Loop Talk</h2>
            </div>

            {/* Desktop Menu */}
            <div className="flex items-center gap-4">
              {/* Real-time Clock */}
              <div className="hidden md:block text-slate-400 text-sm">
                {currentTime.toLocaleTimeString('en-US', { 
                  hour: '2-digit', 
                  minute: '2-digit',
                  hour12: true 
                })} • {currentTime.toLocaleDateString('en-US', { 
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric'
                })}
              </div>
              
              <UserMenu tone="dark" />
            </div>
          </div>
        </div>
      </nav>

      {/* Main Content */}
      <main className="pt-32 pb-16 px-6 bg-gradient-to-b from-slate-50 to-white relative overflow-hidden">
        {/* Gradient Overlay - Bottom Right */}
        <div className="fixed bottom-0 right-0 w-[600px] h-[600px] bg-gradient-to-tl from-emerald-200/40 via-teal-100/20 to-transparent pointer-events-none z-0"></div>
        
        <div className="max-w-6xl mx-auto relative z-10">
          {notice && (
            <div className="mb-8 flex items-center justify-between gap-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-800">
              <p className="text-sm font-medium">{notice}</p>
              <button
                onClick={() => setNotice("")}
                aria-label="Dismiss"
                className="cursor-pointer text-lg leading-none text-emerald-600 hover:text-emerald-800"
              >
                ×
              </button>
            </div>
          )}
          <div className="flex flex-col lg:flex-row items-center gap-12 lg:gap-16">
            {/* Left Side - Text and Actions */}
            <div className="flex-1 w-full max-w-xl">
              {/* Hero Text */}
              <div className="mb-10">
                <h1 className="text-5xl lg:text-3xl font-bold mb-5 text-slate-900 leading-tight">
                  Secure video conferencing for everyone
                </h1>
                <p className="text-lg text-slate-600 leading-relaxed">
                  Connect, collaborate, and celebrate from anywhere with Loop Talk
                </p>
              </div>

              {/* Meeting Actions */}
              <div className="space-y-4">
                {/* Create New Meeting Menu (Task 5.1) */}
                <div className="relative inline-block w-full sm:w-auto" ref={newMeetingMenuRef}>
                  <button
                    type="button"
                    onClick={() => {
                      setCreateError("");
                      setNewMeetingMenuOpen((open) => !open);
                    }}
                    disabled={creatingMeeting}
                    aria-haspopup="menu"
                    aria-expanded={newMeetingMenuOpen}
                    className="w-full sm:w-auto px-8 py-4 rounded-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold text-lg transition shadow-lg hover:shadow-xl inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                      <path d="M6 3.5C6 2.67157 6.67157 2 7.5 2H10V6.5C10 7.05228 10.4477 7.5 11 7.5H15.5V14.5C15.5 15.3284 14.8284 16 14 16H7.5C6.67157 16 6 15.3284 6 14.5V3.5Z" stroke="currentColor" strokeWidth="1.5"/>
                      <path d="M15.5 7.5L10 2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                    </svg>
                    {creatingMeeting ? "Starting meeting..." : "New meeting"}
                  </button>

                  {newMeetingMenuOpen && (
                    <div
                      role="menu"
                      className="absolute left-0 mt-2 w-72 rounded-xl border border-slate-200 bg-white shadow-xl py-2 z-30"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleStartInstantMeeting}
                        disabled={creatingMeeting}
                        className="w-full px-4 py-3 text-left text-slate-800 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-3 transition cursor-pointer"
                      >
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" className="shrink-0 text-emerald-600">
                          <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                        </svg>
                        <div>
                          <div className="font-semibold text-sm">
                            {creatingMeeting ? "Starting..." : "Start an instant meeting"}
                          </div>
                          <div className="text-xs text-slate-500">
                            Starts right away with default settings
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setNewMeetingMenuOpen(false);
                          setCreateError("");
                          setSettingsModalOpen(true);
                        }}
                        disabled={creatingMeeting}
                        className="w-full px-4 py-3 text-left text-slate-800 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-3 transition cursor-pointer"
                      >
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" className="shrink-0 text-emerald-600">
                          <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" stroke="currentColor" strokeWidth="1.8" />
                          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c0 .69.4 1.31 1.02 1.58.15.07.32.1.49.1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        <div>
                          <div className="font-semibold text-sm">Create with settings</div>
                          <div className="text-xs text-slate-500">
                            Choose title, password, and entry rules
                          </div>
                        </div>
                      </button>
                    </div>
                  )}
                </div>

                {createError && (
                  <p role="alert" className="text-sm text-red-600 font-medium">
                    {createError}
                  </p>
                )}

                {/* Join Meeting Input (Task 5.3) */}
                <div>
                  <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                    <div className="relative flex-1">
                      <input
                        type="text"
                        value={meetingCode}
                        onChange={(e) => {
                          setMeetingCode(e.target.value);
                          if (joinError) setJoinError("");
                        }}
                        onKeyDown={handleKeyPress}
                        placeholder="Enter a code or link"
                        aria-invalid={Boolean(joinError)}
                        className="w-full px-4 py-4 rounded-lg border border-slate-300 text-slate-900 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-transparent transition text-base"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleJoinVideoCall}
                      disabled={!meetingCode.trim() || joiningMeeting}
                      className="px-8 py-4 rounded-lg text-emerald-600 hover:bg-emerald-50 disabled:text-slate-400 disabled:hover:bg-transparent disabled:cursor-not-allowed font-semibold text-lg transition cursor-pointer"
                    >
                      {joiningMeeting ? "Checking..." : "Join"}
                    </button>
                  </div>
                  {joinError && (
                    <p role="alert" className="mt-2 text-sm text-red-600 font-medium">
                      {joinError}
                    </p>
                  )}
                </div>
              </div>

              {/* Divider */}
              <div className="my-8 border-t border-slate-200"></div>

              {/* Info Link */}
              <a 
                href="#features" 
                className="text-emerald-600 hover:underline font-semibold inline-flex items-center gap-1"
              >
                Get details on everyone
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path d="M6 12L10 8L6 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </a>
            </div>

            {/* Right Side - Illustration */}
            <div className="flex-1 w-full max-w-lg">
              <div className="relative">
                {/* Main circular background */}
                <div className="w-full aspect-square rounded-full bg-gradient-to-br from-blue-50 to-blue-100 flex items-center justify-center relative overflow-hidden shadow-xl">
                  {/* Connection icon circle */}
                  <div className="absolute top-1/4 left-1/2 transform -translate-x-1/2 -translate-y-1/2 w-24 h-24 rounded-full bg-blue-500 flex items-center justify-center shadow-lg z-10">
                    <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
                      <path d="M20 16H28M20 16C20 13.7909 18.2091 12 16 12C13.7909 12 12 13.7909 12 16C12 18.2091 13.7909 20 16 20C18.2091 20 20 18.2091 20 16ZM20 16V20M28 16C28 13.7909 29.7909 12 32 12C34.2091 12 36 13.7909 36 16C36 18.2091 34.2091 20 32 20C29.7909 20 28 18.2091 28 16ZM28 16V20M20 20H28M20 20V28M28 20V28M20 28H28M20 28C20 30.2091 18.2091 32 16 32C13.7909 32 12 30.2091 12 28C12 25.7909 13.7909 24 16 24C18.2091 24 20 25.7909 20 28ZM28 28C28 30.2091 29.7909 32 32 32C34.2091 32 36 30.2091 36 28C36 25.7909 34.2091 24 32 24C29.7909 24 28 25.7909 28 28Z" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  </div>

                  {/* Person 1 - Left */}
                  <div className="absolute left-[15%] top-1/2 transform -translate-y-1/2">
                    <div className="relative">
                      {/* Laptop */}
                      <div className="w-28 h-20 bg-slate-700 rounded-lg relative shadow-md">
                        <div className="absolute inset-2 bg-slate-900 rounded"></div>
                      </div>
                      {/* Person */}
                      <div className="absolute -top-12 left-1/2 transform -translate-x-1/2">
                        {/* Head */}
                        <div className="w-10 h-10 rounded-full bg-amber-400 relative">
                          {/* Hair */}
                          <div className="absolute -top-2 left-1 w-8 h-6 rounded-full bg-orange-800"></div>
                        </div>
                        {/* Body */}
                        <div className="w-16 h-16 bg-amber-500 rounded-b-full mt-1"></div>
                      </div>
                    </div>
                  </div>

                  {/* Person 2 - Right */}
                  <div className="absolute right-[15%] top-1/2 transform -translate-y-1/2">
                    <div className="relative">
                      {/* Laptop */}
                      <div className="w-28 h-20 bg-slate-700 rounded-lg relative shadow-md">
                        <div className="absolute inset-2 bg-slate-900 rounded"></div>
                      </div>
                      {/* Person */}
                      <div className="absolute -top-12 left-1/2 transform -translate-x-1/2">
                        {/* Head */}
                        <div className="w-10 h-10 rounded-full bg-amber-300 relative">
                          {/* Hair */}
                          <div className="absolute -top-3 -left-1 w-12 h-8 rounded-full bg-gray-900"></div>
                        </div>
                        {/* Body */}
                        <div className="w-16 h-16 bg-emerald-500 rounded-b-full mt-1"></div>
                      </div>
                    </div>
                  </div>

                  {/* Table/Desk Base */}
                  <div className="absolute bottom-[20%] left-1/2 transform -translate-x-1/2 w-3/4 h-32">
                    <div className="w-full h-full bg-gradient-to-b from-slate-100 to-slate-200 rounded-t-full opacity-60"></div>
                  </div>
                </div>

                {/* Carousel Navigation Dots */}
                <div className="flex justify-center gap-2 mt-8">
                  <button className="w-2 h-2 rounded-full bg-emerald-600"></button>
                  <button className="w-2 h-2 rounded-full bg-slate-300"></button>
                  <button className="w-2 h-2 rounded-full bg-slate-300"></button>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Features Section */}
          <div className="mt-20 pt-12 border-t border-slate-200">
            <h3 className="text-3xl font-bold text-slate-900 mb-4 text-center">
              Get a link you can share
            </h3>
            <p className="text-center text-slate-600 max-w-2xl mx-auto text-lg leading-relaxed">
              Create instant meetings with just a click. Share the link with anyone to get started with secure video conferencing. 
              No downloads required - join directly from your browser.
            </p>
          </div>
        </div>
      </main>

      <CreateMeetingModal
        isOpen={settingsModalOpen}
        onClose={() => setSettingsModalOpen(false)}
        onStartMeeting={(meeting) => {
          setSettingsModalOpen(false);
          navigate(`/${meeting.code}`, {
            state: { meeting, isHost: true },
          });
        }}
      />
    </div>
  );
}

export default withAuth(Home);