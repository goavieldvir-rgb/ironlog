import React from 'react'

// Decoration for the Home streak row when a streak has just been filled
// (see lib/streakCelebrate.js). `play` is null, or { from, delay } while it plays.
// Nothing here is read out and nothing takes focus or space of its own.

const SPARKS = [0, 60, 120, 180, 240, 300]

// A streak's icon. While playing: a dot drops onto it, it turns from dim to
// the accent with a clear pop, a soft glow blooms behind it, two rings
// spread out from it and a few sparks fly off.
export function StreakIcon({ Icon, kept, play, onDone }) {
  const cls = kept ? 'text-accent' : 'text-chalkdim/60'
  if (!play) return <Icon size={16} aria-hidden="true" className={`${cls} shrink-0`} />
  return (
    <span className="relative inline-flex shrink-0" aria-hidden="true" style={{ '--sc-delay': `${play.delay || 0}ms` }}>
      <span className="sc-glow" />
      <Icon
        size={16}
        aria-hidden="true"
        className={`${cls} sc-icon`}
        onAnimationEnd={(e) => {
          if (e.animationName === 'sc-icon') onDone?.()
        }}
      />
      <span className="sc-ring" />
      <span className="sc-ring sc-ring2" />
      {SPARKS.map((a) => (
        <span key={a} className="sc-spark" style={{ '--sc-a': `${a}deg` }} />
      ))}
      <span className="sc-dot" />
    </span>
  )
}

// A streak's number. While playing it swells in the accent color and
// settles back; when the number changed, the old one slides up and out
// while the new one comes in from below. Both sit in the same cell, so the
// width is the wider of the two and nothing moves.
export function StreakNum({ value, play, className = '' }) {
  if (!play) return <span className={className}>{value}</span>
  const style = { '--sc-delay': `${play.delay || 0}ms` }
  if (play.from == null)
    return (
      <span className={`${className} sc-num`} style={style}>
        {value}
      </span>
    )
  return (
    <span className={`${className} sc-num sc-roll`} aria-hidden="true" style={style}>
      <span className="sc-out">{play.from}</span>
      <span className="sc-in">{value}</span>
    </span>
  )
}
