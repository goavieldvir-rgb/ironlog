import React, { useCallback, useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { supabase } from '../supabase.js'
import { useAdmin } from '../context/AdminContext.jsx'
import { useLanguage } from '../context/LanguageContext.jsx'
import { useFeedback } from '../context/FeedbackContext.jsx'
import { Card, Button, EmptyState, LoadError } from './ui.jsx'
import { PageLoader } from './Loading.jsx'
import { fmtDate } from '../lib/dates.js'

// Owner only: messages that people reported (Messages > Report). Each report
// keeps the sender and the text as they were, so it still means something if
// the message is deleted. "Mark reviewed" is the only change possible.
export default function Reports() {
  const { isOwner } = useAdmin()
  const { t, lang } = useLanguage()
  const { toast } = useFeedback()
  const [rows, setRows] = useState(null)
  const [names, setNames] = useState({})
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    setError(null)
    const { data, error: err } = await supabase
      .from('message_reports')
      .select('id, reporter_id, sender_id, trainee_id, message_body, created_at, reviewed_at')
      .order('created_at', { ascending: false })
      .limit(100)
    if (err) {
      console.error(err)
      setError(err)
      return
    }
    const ids = [...new Set((data || []).flatMap((r) => [r.reporter_id, r.sender_id]).filter(Boolean))]
    if (ids.length) {
      const { data: people } = await supabase.from('profiles').select('id, full_name, email').in('id', ids)
      setNames(Object.fromEntries((people || []).map((p) => [p.id, p.full_name || p.email || ''])))
    }
    setRows(data || [])
  }, [])

  useEffect(() => {
    if (isOwner) load()
  }, [isOwner, load])

  async function markReviewed(id) {
    const { error: err } = await supabase.from('message_reports').update({ reviewed_at: new Date().toISOString() }).eq('id', id)
    if (err) {
      console.error(err)
      toast(t('reports.failed'), 'error')
      return
    }
    setRows((r) => r.map((x) => (x.id === id ? { ...x, reviewed_at: new Date().toISOString() } : x)))
  }

  if (!isOwner) return <Navigate to="/" replace />
  if (error) return <LoadError onRetry={load} />
  if (!rows) return <PageLoader />

  const who = (id) => names[id] || t('reports.unknown')
  return (
    <div className="flex flex-col gap-4 max-w-2xl">
      <Link to="/people" className="text-chalkdim text-xs hover:text-chalk w-fit inline-flex items-center min-h-[44px]">
        {t('reports.back')}
      </Link>
      <div>
        <div className="eyebrow mb-1">{t('reports.eyebrow')}</div>
        <h1 className="text-3xl">{t('reports.title')}</h1>
        <p className="text-chalkdim text-sm mt-1">{t('reports.hint')}</p>
      </div>
      {rows.length === 0 ? (
        <EmptyState title={t('reports.emptyTitle')} body={t('reports.emptyBody')} />
      ) : (
        rows.map((r) => (
          <Card key={r.id} className="flex flex-col gap-2">
            <div className="text-xs text-chalkdim">
              <bdi>{fmtDate(lang, new Date(r.created_at), { day: 'numeric', month: 'short', year: 'numeric' })}</bdi>
              {' · '}
              {t('reports.by', { name: who(r.reporter_id) })}
            </div>
            <p className="text-sm">{t('reports.sentBy', { name: who(r.sender_id) })}</p>
            <blockquote className="rounded-[14px] bg-surface2 px-3.5 py-2 text-[15px] leading-5 whitespace-pre-wrap break-words">
              <bdi dir="auto">{r.message_body}</bdi>
            </blockquote>
            {r.reviewed_at ? (
              <span className="text-xs text-chalkdim">{t('reports.reviewed')}</span>
            ) : (
              <Button variant="ghost" className="self-start" onClick={() => markReviewed(r.id)}>
                {t('reports.markReviewed')}
              </Button>
            )}
          </Card>
        ))
      )}
    </div>
  )
}
