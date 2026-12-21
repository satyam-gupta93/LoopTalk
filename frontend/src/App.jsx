import './App.css';
import { Route, BrowserRouter as Router, Routes } from 'react-router-dom';
import LandingPage from './pages/LandingPage.jsx';
import Authentication from './pages/Authentication.jsx';
import { AuthProvider } from './contexts/AuthContext';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import VideoMeet from './pages/VideoMeet';
import Home from './pages/Home.jsx';
import History from './pages/History.jsx';

function App() {
  return (
    <div className="App">
      <Router>
        {/* Wrap routes with AuthProvider  */}
        <AuthProvider>
        <Routes>
          <Route path='/' element={<LandingPage />} />
          <Route path='/auth' element={<Authentication />} />
          <Route path='/home' element={<Home />} />
          <Route path='/history' element={<History/>} />
          <Route
            path='/profile'
            element={
              <ProtectedRoute>
                <Home />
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
          <Route path='/:url' element={<VideoMeet />} />
        </Routes>
        </AuthProvider>
      </Router>
    </div>
  );
}

export default App;
