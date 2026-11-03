import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { AuthPage } from '../features/auth/AuthPage'
import { UsernameSetup } from '../features/auth/UsernameSetup'
import { ChatDashboard } from '../features/chat/ChatDashboard'
import { useAuth } from '../features/auth/AuthProvider'

function LoadingScreen(){return <div className="loading-screen"><div className="loading-mark">g</div><span>Preparing your space…</span></div>}
function Protected(){const {user,profile,loading,profileLoading}=useAuth();const location=useLocation();if(loading||profileLoading)return <LoadingScreen/>;if(!user)return <Navigate to="/login" replace state={{from:location}}/>;if(!profile?.username)return <Navigate to="/setup" replace/>;return <Outlet/>}
function SetupGuard(){const {user,profile,loading,profileLoading}=useAuth();if(loading||profileLoading)return <LoadingScreen/>;if(!user)return <Navigate to="/login" replace/>;if(profile?.username)return <Navigate to="/" replace/>;return <UsernameSetup/>}
function PublicOnly(){const {user,profile,loading,profileLoading}=useAuth();if(loading||profileLoading)return <LoadingScreen/>;if(user)return <Navigate to={profile?.username?'/':'/setup'} replace/>;return <AuthPage/>}
function OAuthCallback(){const {user,profile,loading,profileLoading}=useAuth();const params=new URLSearchParams(window.location.search);const authError=params.get('error_description')||params.get('error');if(authError)return <div className="loading-screen"><strong>Sign-in could not be completed.</strong><span>{authError}</span><a href="/login">Return to sign in</a></div>;if(loading||profileLoading)return <LoadingScreen/>;return <Navigate to={!user?'/login':profile?.username?'/':'/setup'} replace/>}
export function AppRouter(){return <Routes><Route path="/login" element={<PublicOnly/>}/><Route path="/auth/callback" element={<OAuthCallback/>}/><Route path="/setup" element={<SetupGuard/>}/><Route element={<Protected/>}><Route path="/" element={<ChatDashboard/>}/></Route><Route path="*" element={<Navigate to="/" replace/>}/></Routes>}
