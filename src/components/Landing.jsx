import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { forceDark } from '../lib/themeMode.js'
import { Link } from 'react-router-dom'
import { Copy, Check } from 'lucide-react'
import { useLanguage } from '../context/LanguageContext.jsx'
import { useFeedback } from '../context/FeedbackContext.jsx'
import { BrandMark } from './Loading.jsx'
import { ForwardArrow } from './DirectionalIcon.jsx'
import { landing, CONTACT_EMAIL } from '../i18n/landing.js'

// The public page at omes.app for coaches who aren't signed in yet. Every
// picture is a real screenshot of the app (public/landing/, made with the
// test harness and demo data), in the page's language.
const shot = (name) => `${import.meta.env.BASE_URL}landing/${name}.webp`

export default function Landing() {
  const { lang, setLang } = useLanguage()
  const c = landing[lang] || landing.en
  const mailto = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(c.mailSubject)}&body=${encodeURIComponent(c.mailBody)}`
  const heroCta = useRef(null)
  const finalCta = useRef(null)
  const showBar = useStickyBar(heroCta, finalCta)

  // The landing page and its screenshots only exist in dark.
  useLayoutEffect(() => forceDark(), [])

  useEffect(() => {
    const before = document.title
    document.title = c.metaTitle
    return () => {
      document.title = before
    }
  }, [c.metaTitle])

  return (
    <div className="min-h-dvh bg-ink text-chalk overflow-x-clip">
      <header
        className="mx-auto max-w-[1160px] px-5 sm:px-8 flex items-center justify-between gap-3"
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 14px)' }}
      >
        <BrandMark />
        <div className="flex items-center gap-2">
          <LangSwitch lang={lang} setLang={setLang} label={c.language} />
          <Link
            to="/login"
            className="hit min-h-[36px] px-3.5 inline-flex items-center rounded-[10px] text-sm font-medium text-chalk bg-surface2 hover:bg-raised2 transition-colors"
          >
            {c.signIn}
          </Link>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="mx-auto max-w-[1160px] px-5 sm:px-8 pt-12 sm:pt-20 lg:pt-24 grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] gap-12 lg:gap-10 items-center">
          <div className="flex flex-col gap-6 lg:pb-16">
            <Eyebrow>{c.eyebrow}</Eyebrow>
            <h1 className="text-[2.625rem] leading-[1.02] sm:text-[3.75rem] lg:text-[4.375rem] font-semibold tracking-[-0.035em] text-balance">
              {c.title}
            </h1>
            <p className="text-chalkdim text-[1.0625rem] sm:text-[1.1875rem] leading-[1.55] max-w-[36rem]">{c.lede}</p>
            <div ref={heroCta} className="flex flex-col gap-3 pt-2">
              <Cta href={mailto} label={c.cta} />
              <p className="text-chalkdim text-sm">{c.ctaNote}</p>
            </div>
            <p className="text-sm text-chalkdim">
              {c.haveAccount}{' '}
              <Link to="/login" className="hit text-chalk underline underline-offset-4 decoration-line hover:decoration-chalk">
                {c.signIn}
              </Link>
            </p>
          </div>

          <div className="relative h-[560px] sm:h-[640px] lg:h-[700px] overflow-hidden lp-fade-bottom">
            <div className="absolute inset-x-0 top-0 flex justify-center">
              <Phone
                src={shot(`people-${lang}-phone`)}
                alt={c.shotAlt.people}
                className="w-[290px] sm:w-[320px] lg:w-[330px] relative z-10 lg:-translate-x-[22%] rtl:lg:translate-x-[22%]"
                eager
              />
              <Phone
                src={shot(`workout-${lang}-phone`)}
                alt={c.shotAlt.workout}
                className="hidden lg:block w-[300px] absolute top-20 translate-x-[34%] rtl:-translate-x-[34%] opacity-95"
                eager
              />
            </div>
          </div>
        </section>

        {/* Hard facts */}
        <section className="mx-auto max-w-[1160px] px-5 sm:px-8">
          <dl className="grid sm:grid-cols-3 border-y border-line">
            {c.proof.map(([n, label], i) => (
              <div
                key={i}
                className={`flex sm:flex-col items-baseline sm:items-start gap-5 sm:gap-3 py-6 sm:py-9 sm:px-8 first:sm:ps-0 ${i ? 'border-t sm:border-t-0 sm:border-s border-line' : ''}`}
              >
                <dt className="num text-[2.75rem] sm:text-[4rem] leading-none font-semibold tracking-[-0.04em] text-chalk min-w-[5.5ch] sm:min-w-0">
                  {n}
                </dt>
                <dd className="text-chalkdim text-[0.9375rem] leading-snug max-w-[22ch]">{label}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* What it replaces */}
        <section className="mx-auto max-w-[1160px] px-5 sm:px-8 pt-20 sm:pt-32">
          <SectionTitle>{c.replaceTitle}</SectionTitle>
          <ul className="mt-8 sm:mt-10">
            {c.replace.map(([before, after], i) => (
              <li key={i} className="grid sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-1.5 sm:gap-10 py-5 sm:py-6 border-t border-line last:border-b">
                <span className="text-chalkdim text-[1.0625rem] sm:text-[1.25rem] line-through decoration-accent/80 decoration-2">{before}</span>
                <span className="text-chalk text-[1.0625rem] sm:text-[1.25rem] leading-snug">{after}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Features */}
        <div className="flex flex-col gap-28 sm:gap-40 pt-24 sm:pt-40">
          {c.features.map((f, i) => (
            <Feature key={f.key} f={f} n={i + 1} flip={i % 2 === 1} lang={lang} alts={c.shotAlt} />
          ))}
        </div>

        {/* Both languages */}
        <section className="mx-auto max-w-[1160px] px-5 sm:px-8 pt-24 sm:pt-40">
          <div className="rounded-[28px] bg-surface px-5 pt-10 sm:px-12 sm:pt-14 overflow-hidden grid lg:grid-cols-2 gap-10 items-end">
            <div className="flex flex-col gap-4 lg:pb-14 self-center">
              <SectionTitle>{c.bilingualTitle}</SectionTitle>
              <p className="text-chalkdim text-[1.0625rem] leading-[1.6] max-w-[32rem]">{c.bilingualBody}</p>
            </div>
            <div className="h-[340px] sm:h-[460px] overflow-hidden flex justify-center gap-3 sm:gap-5" dir="ltr">
              <Phone src={shot('workout-en-phone')} alt={landing.en.shotAlt.workout} lang="en" className="w-[46%] max-w-[250px]" />
              <Phone src={shot('workout-he-phone')} alt={landing.he.shotAlt.workout} lang="he" className="w-[46%] max-w-[250px] mt-10" />
            </div>
          </div>
        </section>

        {/* Steps */}
        <section className="mx-auto max-w-[1160px] px-5 sm:px-8 pt-24 sm:pt-40">
          <SectionTitle>{c.stepsTitle}</SectionTitle>
          <ol className="mt-8 sm:mt-10 grid sm:grid-cols-3 gap-px bg-line rounded-[20px] overflow-hidden">
            {c.steps.map(([title, body], i) => (
              <li key={i} className="bg-ink sm:bg-surface p-6 sm:p-8 flex flex-col gap-3">
                <span className="num text-accent text-[0.9375rem] font-semibold" dir="ltr">
                  0{i + 1}
                </span>
                <h3 className="text-[1.25rem] font-semibold tracking-[-0.01em]">{title}</h3>
                <p className="text-chalkdim text-[0.9375rem] leading-relaxed">{body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Final call */}
        <section className="mx-auto max-w-[1160px] px-5 sm:px-8 pt-24 sm:pt-40 pb-16">
          <div className="border-t border-line pt-12 sm:pt-16 grid lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-8 lg:gap-16 items-end">
            <div className="flex flex-col gap-5">
              <h2 className="text-[2.375rem] sm:text-[3.5rem] leading-[1.04] font-semibold tracking-[-0.035em] text-balance">{c.finalTitle}</h2>
              <p className="text-chalkdim text-[1.0625rem] leading-[1.6] max-w-[34rem]">{c.finalBody}</p>
            </div>
            <div ref={finalCta} className="flex flex-col gap-4">
              <Cta href={mailto} label={c.cta} />
              <EmailLine copyLabel={c.copy} copiedLabel={c.copied} />
            </div>
          </div>
        </section>
      </main>

      <footer
        className="mx-auto max-w-[1160px] px-5 sm:px-8 pt-8 border-t border-line flex flex-col sm:flex-row gap-4 sm:items-center justify-between text-sm text-chalkdim"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 96px)' }}
      >
        <p>{c.footerLine}</p>
        <nav className="flex gap-5">
          <Link to="/login" className="hit hover:text-chalk">{c.signIn}</Link>
          <Link to="/privacy" className="hit hover:text-chalk">{c.footerPrivacy}</Link>
          <a href={`mailto:${CONTACT_EMAIL}`} className="hit hover:text-chalk" dir="ltr">{CONTACT_EMAIL}</a>
        </nav>
      </footer>

      {/* Phones: the ask stays one tap away once the first button scrolls off. */}
      <div
        className={`lg:hidden fixed inset-x-0 bottom-0 z-30 px-4 pt-3 bg-ink/90 backdrop-blur-md border-t border-line transition-[transform,opacity] duration-slow ${showBar ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0 pointer-events-none'}`}
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}
        aria-hidden={!showBar}
      >
        <Cta href={mailto} label={c.cta} compact tabIndex={showBar ? 0 : -1} />
      </div>
    </div>
  )
}

function Feature({ f, n, flip, lang, alts }) {
  const pictures = {
    people: (
      // The hero already shows People on a phone; here it is the computer view.
      <Screen src={shot(`people-${lang}-desktop`)} alt={alts.desktop} className="w-full" />
    ),
    program: <Phone src={shot(`routine-${lang}-phone`)} alt={alts.program} className="w-[280px] sm:w-[310px]" />,
    workout: <Phone src={shot(`workout-${lang}-phone`)} alt={alts.workout} className="w-[280px] sm:w-[310px]" />,
    nutrition: (
      <Pair
        a={<Phone src={shot(`nutrition-${lang}-phone`)} alt={alts.nutrition} className="w-full" />}
        b={<Phone src={shot(`mealplan-${lang}-phone`)} alt={alts.mealplan} className="w-full" />}
      />
    ),
    checkin: (
      <Pair
        a={<Phone src={shot(`person-${lang}-phone`)} alt={alts.person} className="w-full" />}
        b={<Phone src={shot(`checkin-${lang}-phone`)} alt={alts.checkin} className="w-full" />}
      />
    ),
    brand: (
      <Pair
        a={<Phone src={shot(`brand-${lang}-phone`)} alt={alts.brand} className="w-full" />}
        b={<Phone src={shot(`share-${lang}-phone`)} alt={alts.share} className="w-full" />}
      />
    ),
  }[f.key]

  // People gets the computer screenshot, wide, under its words.
  const wide = f.key === 'people'

  return (
    <section
      className={`mx-auto max-w-[1160px] px-5 sm:px-8 grid gap-10 lg:gap-16 items-center ${wide ? '' : 'lg:grid-cols-2'}`}
    >
      <div className={`flex flex-col gap-5 ${wide ? 'lg:grid lg:grid-cols-2 lg:gap-16 lg:items-end' : ''} ${flip ? 'lg:order-2' : ''}`}>
        <div className="flex flex-col gap-5">
          <Eyebrow>
            <span className="num text-accent" dir="ltr">0{n}</span>
            <span>{f.label}</span>
          </Eyebrow>
          <h2 className="text-[2rem] sm:text-[2.75rem] leading-[1.06] font-semibold tracking-[-0.03em] text-balance">{f.title}</h2>
          <p className="text-chalkdim text-[1.0625rem] leading-[1.6] max-w-[34rem]">{f.body}</p>
        </div>
        <ul className="flex flex-col">
          {f.points.map((p, i) => (
            <li key={i} className="flex gap-3.5 py-3.5 border-t border-line last:border-b text-[0.9375rem] sm:text-base leading-snug">
              <span className="mt-[0.6em] h-[2px] w-3 shrink-0 bg-accent" aria-hidden="true" />
              <span>{p}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className={`flex justify-center ${flip ? 'lg:order-1' : ''}`}>{pictures}</div>
    </section>
  )
}

function Pair({ a, b }) {
  return (
    <div className="w-full max-w-[560px] grid grid-cols-2 gap-3 sm:gap-5 items-start">
      <div>{a}</div>
      <div className="mt-12 sm:mt-16">{b}</div>
    </div>
  )
}

function Phone({ src, alt, className = '', eager = false, lang }) {
  return (
    <figure className={`rounded-[34px] sm:rounded-[40px] bg-[#1C1C1F] p-[6px] sm:p-[7px] ring-1 ring-overlay/[0.07] shadow-[0_40px_90px_-40px_rgba(0,0,0,0.95)] ${className}`}>
      <img
        src={src}
        alt={alt}
        lang={lang}
        width="390"
        height="844"
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        className="block w-full h-auto aspect-[390/844] rounded-[28px] sm:rounded-[33px] bg-surface object-cover object-top"
      />
    </figure>
  )
}

function Screen({ src, alt, className = '' }) {
  return (
    <figure className={`rounded-[12px] sm:rounded-[18px] bg-[#1C1C1F] p-[4px] sm:p-[7px] ring-1 ring-overlay/[0.07] shadow-[0_40px_90px_-40px_rgba(0,0,0,0.95)] ${className}`}>
      <img
        src={src}
        alt={alt}
        width="1440"
        height="836"
        loading="lazy"
        decoding="async"
        className="block w-full h-auto aspect-[1440/836] rounded-[8px] sm:rounded-[12px] bg-surface object-cover object-top"
      />
    </figure>
  )
}

function Eyebrow({ children }) {
  return <p className="flex items-center gap-2.5 text-[0.8125rem] sm:text-sm font-medium text-chalkdim">{children}</p>
}

function SectionTitle({ children }) {
  return <h2 className="text-[1.875rem] sm:text-[2.5rem] leading-[1.08] font-semibold tracking-[-0.03em] text-balance">{children}</h2>
}

function Cta({ href, label, compact = false, ...rest }) {
  return (
    <a
      href={href}
      className={`press group inline-flex items-center justify-between gap-4 rounded-[14px] bg-accent text-onaccent font-semibold hover:bg-accent/90 transition-colors ${compact ? 'w-full min-h-[52px] px-5 text-[1rem]' : 'w-full sm:w-fit min-h-[58px] px-6 text-[1.0625rem]'}`}
      {...rest}
    >
      <span>{label}</span>
      <ForwardArrow size={20} strokeWidth={2.25} className="transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />
    </a>
  )
}

function EmailLine({ copyLabel, copiedLabel }) {
  const { toast } = useFeedback()
  const [done, setDone] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(CONTACT_EMAIL)
      setDone(true)
      toast(copiedLabel)
      setTimeout(() => setDone(false), 2000)
    } catch {
      // No clipboard (an old browser or a blocked permission): the address is on screen anyway.
    }
  }
  return (
    <div className="flex items-center justify-between gap-3 rounded-[14px] bg-surface ps-4 pe-1.5 min-h-[52px]">
      <a href={`mailto:${CONTACT_EMAIL}`} className="flex items-center flex-1 min-w-0 min-h-[44px] text-[0.9375rem] text-chalk" dir="ltr">
        <span className="truncate">{CONTACT_EMAIL}</span>
      </a>
      <button
        type="button"
        onClick={copy}
        className="hit shrink-0 inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-[10px] text-sm text-chalkdim hover:text-chalk hover:bg-surface2 transition-colors"
      >
        {done ? <Check size={16} /> : <Copy size={16} />}
        <span className="sr-only sm:not-sr-only">{copyLabel}</span>
      </button>
    </div>
  )
}

function LangSwitch({ lang, setLang, label }) {
  return (
    <div role="group" aria-label={label} className="flex p-[3px] rounded-[12px] bg-surface text-xs num">
      {[['en', 'EN', 'English'], ['he', 'עב', 'עברית']].map(([code, short, name]) => (
        <button
          key={code}
          type="button"
          onClick={() => setLang(code)}
          aria-pressed={lang === code}
          aria-label={name}
          lang={code}
          className={`hit min-w-[44px] min-h-[30px] rounded-[9px] font-medium transition-colors ${lang === code ? 'bg-raised2 text-chalk' : 'text-chalkdim'}`}
        >
          {short}
        </button>
      ))}
    </div>
  )
}

// The bar shows once the hero's button has scrolled away, and hides again
// when the closing button is on screen, so there are never two at once.
function useStickyBar(heroRef, finalRef) {
  const [heroGone, setHeroGone] = useState(false)
  const [finalShown, setFinalShown] = useState(false)
  useEffect(() => {
    if (!('IntersectionObserver' in window)) return
    const watch = (el, fn) => {
      if (!el) return () => {}
      const io = new IntersectionObserver(([e]) => fn(e))
      io.observe(el)
      return () => io.disconnect()
    }
    const a = watch(heroRef.current, (e) => setHeroGone(!e.isIntersecting && e.boundingClientRect.top < 0))
    const b = watch(finalRef.current, (e) => setFinalShown(e.isIntersecting))
    return () => {
      a()
      b()
    }
  }, [])
  return heroGone && !finalShown
}
