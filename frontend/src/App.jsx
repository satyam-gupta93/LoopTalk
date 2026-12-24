import './App.css';
import { Route, BrowserRouter as Router, Routes } from 'react-router-dom';
import LandingPage from './pages/LandingPage.jsx';
import Authentication from './pages/Authentication.jsx';
import { AuthProvider } from './contexts/AuthContext';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import VerifyEmailBanner from './components/VerifyEmailBanner.jsx';
import MeetingRoute from './pages/MeetingRoute.jsx';
import Home from './pages/Home.jsx';
import History from './pages/History.jsx';
import VerifyEmail from './pages/VerifyEmail.jsx';
import ForgotPassword from './pages/ForgotPassword.jsx';
import ResetPassword from './pages/ResetPassword.jsx';
import Profile from './pages/Profile.jsx';
import CompleteOAuthEmail from './pages/CompleteOAuthEmail.jsx';

function App() {
  return (
    <div className="App">
      <Router>
        {/* Wrap routes with AuthProvider  */}
        <AuthProvider>
        <VerifyEmailBanner />
        <Routes>
          <Route path='/' element={<LandingPage />} />
          <Route path='/auth' element={<Authentication />} />
          <Route path='/auth/complete-email' element={<CompleteOAuthEmail />} />
          <Route path='/forgot-password' element={<ForgotPassword />} />
          <Route path='/reset-password' element={<ResetPassword />} />
          <Route path='/verify-email' element={<VerifyEmail />} />
          <Route path='/home' element={<Home />} />
          <Route path='/history' element={<History/>} />
          <Route
            path='/profile'
            element={
              <ProtectedRoute>
                <Profile />
              </ProtectedRoute>
            }
          />
          <Route
            path='/meetings/new'
            element={
              <ProtectedRoute>
                <Home />
              </ProtectedRoute>
            }
          />
          <Route path='/:url' element={<MeetingRoute />} />
        </Routes>
        </AuthProvider>
      </Router>
    </div>
  );
}

export default App;
