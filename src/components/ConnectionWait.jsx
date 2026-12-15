import React, { useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { useLanguage } from '../context/LanguageContext.jsx'
import { BrandMark, Loader } from './Loading.jsx'
import { Button } from './ui.jsx'

// Shown instead of the launch screen when someone is signed in on this phone
// but the sign-in service isn't answering (no signal, or the service is
// down). The app keeps trying in the background and opens as soon as it gets
// through, so nothing here is required of the person.
export default function ConnectionWait() {
  const { retryNow, forgetSavedLogin } = useAuth()
  const { t } = useLanguage()
  // The button answers at once even though a try can take a while.
  const [trying, setTrying] = useState(false)

  function retry() {
    setTrying(true)
    setTimeout(() => setTrying(false), 2500)
    retryNow()
  }

  return (
    <div
      className="min-h-dvh flex flex-col px-5"
      style={{
        paddingTop: 'calc(env(safe-area-inset-top, 0px) + 16px)',
        paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 20px)',
      }}
    >
      <div className="w-full max-w-sm mx-auto flex">
        <BrandMark />
      </div>
      <div className="flex-1 w-full max-w-sm mx-auto flex flex-col justify-center gap-4 text-center">
        <div className="mx-auto w-24">
          <Loader />
        </div>
        <div role="status" className="flex flex-col gap-4">
          <h1 className="text-[1.375rem] font-semibold text-chalk">{t('connection.title')}</h1>
          <p className="text-[0.9375rem] leading-relaxed text-chalkdim">{t('connection.body')}</p>
        </div>
        <Button onClick={retry} disabled={trying} className="mt-2 w-full">
          {t('connection.retry')}
        </Button>
        <button
          type="button"
          onClick={forgetSavedLogin}
          className="min-h-[44px] text-[0.875rem] text-chalkdim underline underline-offset-4"
        >
          {t('connection.signIn')}
        </button>
      </div>
    </div>
  )
}
