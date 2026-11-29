import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/AuthContext'
import { ThemeProvider } from './lib/ThemeContext'
import Login from './pages/Login'
import Home from './pages/Home'
import Discover from './pages/Discover'
import Library from './pages/Library'
import People from './pages/People'
import QuickRate from './pages/QuickRate'
import MovieNight from './pages/MovieNight'
import Wrapped from './pages/Wrapped'
import ListPage from './pages/ListPage'
import AppShell from './components/AppShell'
import Profile from './pages/Profile'
import Import from './pages/Import'
import NotFound from './pages/NotFound'
import Privacy from './pages/Privacy'
import Messages from './pages/Messages'
import './App.css'

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return (
    <div className="flex min-h-screen items-center justify-center bg-canvas text-ink" role="status">
      <p className="text-center font-display text-5xl font-black uppercase leading-none">
        Absolute<span className="text-brand">Cinema</span>
        <span className="mt-3 block animate-pulse font-body text-sm font-medium normal-case text-ink-muted">Signing you in…</span>
      </p>
    </div>
  )
  if (!user) return <Navigate to="/login" replace />
  return <>{children}</>
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route element={<ProtectedRoute><AppShell /></ProtectedRoute>}>
        <Route path="/" element={<Home />} />
        <Route path="/discover" element={<Discover />} />
        <Route path="/library" element={<Library />} />
        <Route path="/people" element={<People />} />
        <Route path="/quick-rate" element={<QuickRate />} />
        <Route path="/movie-night" element={<MovieNight />} />
        <Route path="/wrapped" element={<Wrapped />} />
        <Route path="/lists/:id" element={<ListPage />} />
        <Route path="/import" element={<Import />} />
        <Route path="/messages" element={<Messages />} />
        <Route path="/messages/:username" element={<Messages />} />
        <Route path="/profile/:username" element={<Profile />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}

function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  )
}

export default App