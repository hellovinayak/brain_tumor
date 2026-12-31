import { useEffect } from "react";
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { motion } from "framer-motion";
import { Brain } from "lucide-react";
import Layout from "./components/Layout";
import NewScanPage from "./pages/NewScanPage";
import ScanPage from "./pages/ScanPage";
import HistoryPage from "./pages/HistoryPage";
import AboutPage from "./pages/AboutPage";
import SettingsPage from "./pages/SettingsPage";
import AuthPage from "./pages/AuthPage";
import ProfilePage from "./pages/ProfilePage";
import { initNative } from "./lib/native";
import { needsServerSetup } from "./lib/platform";
import { useAuth } from "./lib/auth";

const ease = [0.22, 1, 0.36, 1] as const;

function Checking() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas">
      <motion.span
        className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-600 text-white"
        animate={{ scale: [1, 0.94, 1] }}
        transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }}
      >
        <Brain className="h-7 w-7" />
      </motion.span>
    </div>
  );
}

/** Signed-in part of the app, with a short slide between pages. */
function MainApp() {
  const location = useLocation();
  // Scan pages share one key so moving between results does not replay the transition
  const key = location.pathname.split("/")[1] || "home";
  return (
    <Layout>
      {/* Enter-only: a new page slides in; nothing waits on the old one leaving */}
      <motion.div
        key={key}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease }}
      >
        <Routes location={location}>
          <Route path="/" element={<NewScanPage />} />
          <Route path="/scans/:id" element={<ScanPage />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="*" element={<NewScanPage />} />
        </Routes>
      </motion.div>
    </Layout>
  );
}

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const { status } = useAuth();

  useEffect(() => {
    initNative(() => {
      if (window.history.state && window.history.state.idx > 0) {
        navigate(-1);
        return true;
      }
      return false;
    });
  }, [navigate]);

  // New screen starts at the top, like a native app
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  const path = location.pathname;
  const onAuthPage = path === "/login" || path === "/signup";

  // First launch of the app: ask for the server address
  if (needsServerSetup() && path !== "/settings") {
    return <Navigate to="/settings?setup=1" replace />;
  }
  if (status === "checking") return <Checking />;
  if (
    status === "signed-out" &&
    !onAuthPage &&
    !(path === "/settings" && location.search.includes("setup=1"))
  ) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: path === "/" ? undefined : path + location.search }}
      />
    );
  }

  const screen = onAuthPage
    ? "auth"
    : status === "signed-out"
    ? "setup"
    : "app";
  return (
    <motion.div
      key={screen}
      initial={{ opacity: 0, scale: screen === "app" ? 0.985 : 1 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: screen === "app" ? 0.35 : 0.25, ease }}
    >
      {screen === "auth" && <AuthPage />}
      {screen === "setup" && (
        <div
          className="px-4 py-8"
          style={{ paddingTop: "max(2rem, env(safe-area-inset-top))" }}
        >
          <SettingsPage />
        </div>
      )}
      {screen === "app" && <MainApp />}
    </motion.div>
  );
}
