import React from 'react'
import { supabase } from '../supabase.js'
import { useLanguage } from '../context/LanguageContext.jsx'
import { hideSplash } from '../lib/splash.js'
import Wordmark from './Wordmark.jsx'

// Catches any uncaught error anywhere in the app so a single broken page
// shows a friendly recovery screen instead of a blank white page — and logs
// it to Supabase so an admin can actually find out it happened.
//
// This is a class component (React error boundaries require the
// getDerivedStateFromError/componentDidCatch lifecycle, which only exists
// on classes) but its fallback screen still needs translated text. Since
// classes can't call hooks directly, ErrorBoundaryInner takes `t` as a
// prop, and the default-exported functional wrapper below supplies it —
// this only works because LanguageProvider sits above ErrorBoundary in
// main.jsx, so useLanguage() here is always safe to call.
// A screen's code failed to download: offline, or an old deploy's file is gone.
function isChunkError(error) {
  const msg = String(error?.message || error)
  return error?.name === 'ChunkLoadError' || /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Loading chunk .* failed/i.test(msg)
}

class ErrorBoundaryInner extends React.Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error }
  }

  componentDidCatch(error, info) {
    console.error(error, info)
    // Not a bug in the app, so nothing for the coach to triage.
    if (isChunkError(error)) {
      hideSplash()
      return
    }
    // The launch screen would otherwise sit on top of the recovery screen.
    hideSplash()
    this.logError(error, info)
  }

  async logError(error, info) {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession()
      // Only signed-in people can file a report (the database refuses the rest).
      if (!session?.user) return
      await supabase.from('error_logs').insert({
        user_id: session.user.id,
        message: String(error?.message || error).slice(0, 2000),
        stack: String(error?.stack || '').slice(0, 4000),
        component_stack: String(info?.componentStack || '').slice(0, 4000),
        // Not the query string: an invite link carries an email address there.
        url: (window.location.origin + window.location.pathname + window.location.hash).slice(0, 500),
      })
    } catch (e) {
      // If logging itself fails (e.g. offline), there's nothing more useful
      // to do than note it locally — the user still sees the recovery screen.
      console.error('Failed to log error', e)
    }
  }

  render() {
    if (this.state.hasError) {
      const { t } = this.props
      const chunk = isChunkError(this.state.error)
      return (
        <div className="min-h-dvh flex items-center justify-center px-4" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
          <div className="max-w-sm text-center flex flex-col gap-4">
            <div className="flex justify-center"><Wordmark height={13} className="text-chalkdim mx-auto" /></div>
            <h1 className="text-3xl">{t(chunk ? 'errorBoundary.offlineTitle' : 'errorBoundary.title')}</h1>
            <p className="text-chalkdim text-sm">{t(chunk ? 'errorBoundary.offlineBody' : 'errorBoundary.body')}</p>
            <button
              onClick={() => window.location.reload()}
              className="bg-ironbtn text-onfill rounded-md px-4 py-2 text-sm font-medium hover:bg-ironbtn/90 mx-auto"
            >
              {t(chunk ? 'errorBoundary.offlineRetry' : 'errorBoundary.reload')}
            </button>
            {/* HashRouter keeps the failing route across a reload, so offer a
                way out to the home screen as well. */}
            <button
              onClick={() => { window.location.hash = '#/'; window.location.reload() }}
              className="text-chalkdim text-sm underline underline-offset-4 min-h-[44px] mx-auto"
            >
              {t('errorBoundary.goHome')}
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

export default function ErrorBoundary({ children }) {
  const { t } = useLanguage()
  return <ErrorBoundaryInner t={t}>{children}</ErrorBoundaryInner>
}
