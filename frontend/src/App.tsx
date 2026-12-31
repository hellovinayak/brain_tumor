import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import Layout from './components/Layout';
import NewScanPage from './pages/NewScanPage';
import ScanPage from './pages/ScanPage';
import HistoryPage from './pages/HistoryPage';
import AboutPage from './pages/AboutPage';
import SettingsPage from './pages/SettingsPage';
import { initNative } from './lib/native';
import { needsServerSetup } from './lib/platform';

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    initNative(() => {
      if (window.history.state && window.history.state.idx > 0) {
        navigate(-1);
        return true;
      }
      return false;
    });
  }, [navigate]);

  // First launch of the app: ask for the server address
  if (needsServerSetup() && location.pathname !== '/settings') {
    return <Navigate to="/settings?setup=1" replace />;
  }

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<NewScanPage />} />
        <Route path="/scans/:id" element={<ScanPage />} />
        <Route path="/history" element={<HistoryPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<NewScanPage />} />
      </Routes>
    </Layout>
  );
}
