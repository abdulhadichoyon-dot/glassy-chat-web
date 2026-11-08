import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { AuthProvider } from './features/auth/AuthProvider'
import { AppRouter } from './app/router'
import './styles/index.css'
import './styles/calls.css'
import { CallProvider } from './features/calls/CallProvider'
import { CallOverlay } from './features/calls/CallOverlay'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><BrowserRouter><AuthProvider><CallProvider><AppRouter/><CallOverlay /></CallProvider></AuthProvider></BrowserRouter></React.StrictMode>,
)
