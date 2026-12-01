import React from 'react'
import { Link } from 'react-router-dom'
import { useLanguage } from '../context/LanguageContext.jsx'
import { CONTACT_EMAIL } from '../i18n/landing.js'
import { useAuth } from '../context/AuthContext.jsx'
import { Card, Button } from './ui.jsx'

// A public page (no sign-in) that says how to delete your account and data,
// what is removed and what can remain. App stores ask for a link to it.
export default function DeleteAccountInfo() {
  const { t } = useLanguage()
  const { user } = useAuth()
  const steps = t('deleteInfo.steps')
  const contact = t('deleteInfo.coachBody', { email: CONTACT_EMAIL })

  return (
    <div className="min-h-dvh bg-ink px-4 pb-8 flex justify-center" style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 2rem)' }}>
      <div className="w-full max-w-2xl flex flex-col gap-4">
        <Link to="/" className="text-chalkdim text-xs hover:text-chalk w-fit inline-flex items-center min-h-[44px]">
          {t('deleteInfo.back')}
        </Link>
        <div>
          <h1 className="text-3xl">{t('deleteInfo.title')}</h1>
          <p className="text-chalkdim text-sm mt-2 leading-relaxed">{t('deleteInfo.intro')}</p>
        </div>
        <Card className="flex flex-col gap-2">
          <h2 className="text-base">{t('deleteInfo.stepsHeading')}</h2>
          <ol className="list-decimal ps-5 text-chalkdim text-sm leading-relaxed flex flex-col gap-1">
            {steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          {user && (
            <Button to="/account" className="self-start mt-1">
              {t('account.deleteTitle')}
            </Button>
          )}
        </Card>
        <Card className="flex flex-col gap-1">
          <h2 className="text-base">{t('deleteInfo.deletedHeading')}</h2>
          <p className="text-chalkdim text-sm leading-relaxed">{t('deleteInfo.deletedBody')}</p>
        </Card>
        <Card className="flex flex-col gap-1">
          <h2 className="text-base">{t('deleteInfo.keptHeading')}</h2>
          <p className="text-chalkdim text-sm leading-relaxed">{t('deleteInfo.keptBody')}</p>
        </Card>
        <Card className="flex flex-col gap-1">
          <h2 className="text-base">{t('deleteInfo.coachHeading')}</h2>
          <p className="text-chalkdim text-sm leading-relaxed"><bdi>{contact}</bdi></p>
        </Card>
      </div>
    </div>
  )
}
