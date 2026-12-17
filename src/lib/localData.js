// Removes what the app keeps on this phone for one account, for when that
// account has just been deleted: unfinished workouts, finished workouts still
// waiting to be sent, routines being built, favourites, hidden cards and the
// like. Every one of those keys holds the account id as a whole ":"-separated
// piece (ironlog:draft:<uid>:..., ironlog:outbox:<uid>:..., the routine
// builder's <signed-in uid>:<routine owner uid>, omes:streak-seen:<uid>, ...),
// so one sweep finds them,
// including a coach's builder drafts for that person. A queued workout of
// someone else's that was meant for this account is removed too: it could
// never be accepted now.
//
// Not touched: settings that aren't about the person (language, theme, the
// install hint) and other accounts' data.

export function clearLocalDataFor(uid) {
  if (!uid) return
  try {
    const keys = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key || !(key.startsWith('ironlog:') || key.startsWith('omes:'))) continue
      if (key.split(':').includes(uid)) {
        keys.push(key)
        continue
      }
      if (key.startsWith('ironlog:outbox:')) {
        try {
          if (JSON.parse(localStorage.getItem(key))?.targetUid === uid) keys.push(key)
        } catch {
          // unreadable: leave it alone
        }
      }
    }
    keys.forEach((key) => localStorage.removeItem(key)) // after the loop, so indexes stay put
    window.dispatchEvent(new Event('ironlog:outbox-changed'))
    window.dispatchEvent(new Event('ironlog:drafts-changed'))
  } catch {
    // private mode or no window: nothing was stored
  }
}
