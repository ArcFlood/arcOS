import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import { MotionGlobalConfig } from 'framer-motion'
import { prefersReducedMotion } from './utils/motion'

MotionGlobalConfig.skipAnimations = prefersReducedMotion()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
