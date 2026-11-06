import { useEffect, useState } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { AuthPage } from '../features/auth/AuthPage'
import { UsernameSetup } from '../features/auth/UsernameSetup'
import { ChatDashboard } from '../features/chat/ChatDashboard'
import { useAuth } from '../features/auth/AuthProvider'

function LoadingScreen(){return <div className="loading-screen"><div className="loading-mark">g</div><span>Preparing your space…</span></div>}
function ProfileErrorScreen({message,onRetry}:{message:string;onRetry:()=>void}){
  return (
    <div className="loading-screen" role="alert">
      <strong>We couldn&apos;t load your profile.</strong>
      <span>{message}</span>
      <button className="primary-button pill-action" onClick={onRetry} type="button"><span className="pill-action-content">Try again</span></button>
      <a href="/login">Return to sign in</a>
    </div>
  )
}
function Protected(){const {user,profile,loading,profileLoading,profileError,reloadProfile}=useAuth();const location=useLocation();if(loading||profileLoading)return <LoadingScreen/>;if(!user)return <Navigate to="/login" replace state={{from:location}}/>;if(profileError)return <ProfileErrorScreen message={profileError} onRetry={reloadProfile}/>;if(!profile?.username)return <Navigate to="/setup" replace/>;return <Outlet/>}
function SetupGuard(){const {user,profile,loading,profileLoading,profileError,reloadProfile}=useAuth();if(loading||profileLoading)return <LoadingScreen/>;if(!user)return <Navigate to="/login" replace/>;if(profileError)return <ProfileErrorScreen message={profileError} onRetry={reloadProfile}/>;if(profile?.username)return <Navigate to="/" replace/>;return <UsernameSetup/>}
function PublicOnly(){const {user,profile,loading,profileLoading,profileError,reloadProfile}=useAuth();if(loading||profileLoading)return <LoadingScreen/>;if(user){if(profileError)return <ProfileErrorScreen message={profileError} onRetry={reloadProfile}/>;return <Navigate to={profile?.username?'/':'/setup'} replace/>}return <AuthPage/>}
function OAuthCallback(){
  const {user,profile,loading,profileLoading,profileError,reloadProfile}=useAuth()
  const params=new URLSearchParams(window.location.search)
  const authError=params.get('error_description')||params.get('error')
  // The PKCE code exchange finishes after getSession() resolves, so give the
  // SIGNED_IN event a moment before deciding the user is signed out.
  const [graceElapsed,setGraceElapsed]=useState(false)
  useEffect(()=>{const timer=window.setTimeout(()=>setGraceElapsed(true),2000);return ()=>window.clearTimeout(timer)},[])
  if(authError)return <div className="loading-screen"><strong>Sign-in could not be completed.</strong><span>{authError}</span><a href="/login">Return to sign in</a></div>
  if(loading||profileLoading)return <LoadingScreen/>
  if(!user&&!graceElapsed)return <LoadingScreen/>
  if(!user)return <Navigate to="/login" replace/>
  if(profileError)return <ProfileErrorScreen message={profileError} onRetry={reloadProfile}/>
  return <Navigate to={profile?.username?'/':'/setup'} replace/>
}
export function AppRouter(){return <Routes><Route path="/login" element={<PublicOnly/>}/><Route path="/auth/callback" element={<OAuthCallback/>}/><Route path="/setup" element={<SetupGuard/>}/><Route element={<Protected/>}><Route path="/" element={<ChatDashboard/>}/></Route><Route path="*" element={<Navigate to="/" replace/>}/></Routes>}
