import { Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import NewScanPage from './pages/NewScanPage';
import ScanPage from './pages/ScanPage';
import HistoryPage from './pages/HistoryPage';
import AboutPage from './pages/AboutPage';

export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<NewScanPage />} />
        <Route path="/scans/:id" element={<ScanPage />} />
        <Route path="/history" element={<HistoryPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="*" element={<NewScanPage />} />
      </Routes>
    </Layout>
  );
}
